import { Component, effect, inject, input, model, output, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { DialogModule } from 'primeng/dialog';
import {
  ActiveSessionExercise,
  ExerciseSetMetrics,
  ExerciseTrackingType,
  WorkoutLog,
  WorkoutSetType,
  WORKOUT_SET_TYPE_LABELS,
  inferTrackingType,
  resolveExerciseTrackingType,
} from '../../models/workout.models';
import { ExerciseSummary } from '../../models/exercises.models';
import { ExerciseApiService } from '../../services/exercise-api.service';
import { WorkoutSupabaseService } from '../../services/workout-supabase.service';
import { getEquipmentMeta } from '../exercise-gallery-drawer/equipment-icons';
import { ExerciseGalleryDrawerComponent } from '../exercise-gallery-drawer/exercise-gallery-drawer.component';
import { CustomExerciseModalComponent } from '../custom-exercise-modal/custom-exercise-modal.component';
import { SetTypeSheetComponent, getCompactSetDisplay } from '../set-type-sheet/set-type-sheet.component';
import { NumericOnlyDirective } from '../../../../shared/directives/numeric-only.directive';
import { GymWeightQuickBarComponent } from '../../../../shared/components/gym-weight-quick-bar/gym-weight-quick-bar.component';

export interface EditableLogSet {
  set_number: number;
  set_type: WorkoutSetType;
  reps_completed: number;
  weight_used: number;
  weight_unit: 'lb' | 'kg';
  is_completed: boolean;
  rpe?: number | null;
  duration_seconds?: number | null;
  duration_minutes?: number | null;
  metrics: ExerciseSetMetrics;
}

export interface EditableLogExercise {
  id?: string;
  exercise_api_id?: string | null;
  is_custom?: boolean;
  exercise_name: string;
  target_muscle?: string | null;
  secondary_muscles?: string[];
  equipment?: string | null;
  tracking_type: ExerciseTrackingType;
  media_urls?: string[];
  rest_seconds?: number;
  notes?: string | null;
  image_url?: string;
  gif_url?: string;
  instruction_steps?: string[];
  sets: EditableLogSet[];
}

@Component({
  selector: 'app-workout-log-edit-modal',
  standalone: true,
  imports: [CommonModule, FormsModule, DialogModule, ExerciseGalleryDrawerComponent, CustomExerciseModalComponent, SetTypeSheetComponent, NumericOnlyDirective, GymWeightQuickBarComponent],
  templateUrl: './workout-log-edit-modal.component.html'
})
export class WorkoutLogEditModalComponent {
  private readonly workoutService = inject(WorkoutSupabaseService);
  private readonly exerciseApi = inject(ExerciseApiService);

  visible = model<boolean>(false);
  log = input<WorkoutLog | null>(null);
  saved = output<WorkoutLog>();

  // Campos editables del entrenamiento
  editRoutineName = signal<string>('');
  editWorkoutDate = signal<string>('');
  editDurationMinutes = signal<number>(45);
  editLocation = signal<string>('');
  editNotes = signal<string>('');
  editVolumeUnit = signal<'lb' | 'kg'>('lb');
  activeWeightTarget = signal<{ exIdx: number; setIdx: number } | null>(null);

  getActiveWeightExercise(): EditableLogExercise | null {
    const t = this.activeWeightTarget();
    if (!t) return null;
    return this.editExercises()[t.exIdx] || null;
  }

  getActiveWeightSet(): EditableLogSet | null {
    const t = this.activeWeightTarget();
    const ex = this.getActiveWeightExercise();
    if (!t || !ex) return null;
    return ex.sets[t.setIdx] || null;
  }

  onWeightFocus(exIdx: number, setIdx: number): void {
    this.activeWeightTarget.set({ exIdx, setIdx });
  }

  onWeightBlur(): void {
    setTimeout(() => {
      this.activeWeightTarget.set(null);
    }, 120);
  }

  applyQuickWeight(weight: number): void {
    const t = this.activeWeightTarget();
    if (!t) return;
    this.editExercises.update((list) =>
      list.map((ex, i) => {
        if (i !== t.exIdx) return ex;
        const sets = ex.sets.map((s, j) => (j === t.setIdx ? { ...s, weight_used: weight } : s));
        return { ...ex, sets };
      })
    );
  }

  applyQuickWeightUnit(unit: 'lb' | 'kg'): void {
    this.editVolumeUnit.set(unit);
    this.editExercises.update((list) =>
      list.map((ex) => ({
        ...ex,
        sets: ex.sets.map((s) => ({ ...s, weight_unit: unit })),
      }))
    );
  }

  dismissWeightBar(): void {
    this.activeWeightTarget.set(null);
    if (typeof document !== 'undefined' && document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
  }
  bannerPhotoUrl = signal<string | null>(null);
  editExercises = signal<EditableLogExercise[]>([]);

  // Inspección de ejercicio (Instrucciones + GIF) y modales para añadir ejercicios
  inspectedExercise = signal<EditableLogExercise | null>(null);
  isBodyMapPickerOpen = signal<boolean>(false);
  isCustomModalOpen = signal<boolean>(false);

  isSaving = signal<boolean>(false);
  saveError = signal<string | null>(null);

  readonly setTypeLabels = WORKOUT_SET_TYPE_LABELS;
  readonly setTypes: WorkoutSetType[] = ['WARMUP', 'WORKING', 'DROPSET', 'FAILURE', 'AMRAP', 'SUPERSET'];
  setSheetVisible = signal<boolean>(false);
  setSheetTarget = signal<{ exIdx: number; setIdx: number; setType: WorkoutSetType; setNumber: number; canDelete: boolean } | null>(null);
  getCompactSetDisplay = getCompactSetDisplay;
  resolveExerciseTrackingType = resolveExerciseTrackingType;

  openSetTypeSheet(exIdx: number, setIdx: number): void {
    const ex = this.editExercises()[exIdx];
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
    const list = [...this.editExercises()];
    if (list[t.exIdx]?.sets?.[t.setIdx]) {
      list[t.exIdx].sets[t.setIdx].set_type = type;
      this.editExercises.set([...list]);
    }
  }

  onSetDeletedFromSheet(): void {
    const t = this.setSheetTarget();
    if (!t) return;
    const list = [...this.editExercises()];
    const ex = list[t.exIdx];
    if (ex && ex.sets.length > 1) {
      ex.sets.splice(t.setIdx, 1);
      ex.sets = ex.sets.map((s, i) => ({ ...s, set_number: i + 1 }));
      this.editExercises.set([...list]);
    }
  }

  constructor() {
    effect(
      () => {
        const l = this.log();
        if (l) {
          this.initializeForm(l);
        }
      },
      { allowSignalWrites: true }
    );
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

  private initializeForm(l: WorkoutLog): void {
    this.editRoutineName.set(l.routine_name || 'Entrenamiento');
    this.editWorkoutDate.set(this.formatDateForInput(l.workout_date));
    this.editDurationMinutes.set(l.duration_minutes || 45);
    this.editLocation.set(l.location || '');
    this.editNotes.set(l.notes || '');
    this.editVolumeUnit.set(l.volume_unit || 'lb');
    this.bannerPhotoUrl.set(l.photo_url || null);
    this.saveError.set(null);

    // Recuperar ejercicios: si l.exercises está vacío o no existe, buscar en workoutService
    let exList = l.exercises || [];
    if (exList.length === 0) {
      const fromService = this.workoutService.workoutLogs().find((item) => item.id === l.id);
      if (fromService?.exercises && fromService.exercises.length > 0) {
        exList = fromService.exercises;
      }
    }

    const exercises: EditableLogExercise[] = exList.map((ex) => ({
      id: ex.id,
      exercise_api_id: ex.exercise_api_id || null,
      is_custom: ex.is_custom ?? true,
      exercise_name: ex.exercise_name,
      target_muscle: ex.target_muscle,
      secondary_muscles: ex.secondary_muscles || [],
      equipment: ex.equipment,
      tracking_type: resolveExerciseTrackingType(ex as any),
      media_urls: ex.media_urls || [],
      rest_seconds: ex.rest_seconds || 90,
      notes: ex.notes,
      image_url: ex.image_url,
      gif_url: ex.gif_url,
      instruction_steps: ex.instruction_steps,
      sets: (ex.sets || []).map((s: any, idx) => {
        const durSec = s.duration_seconds != null ? Number(s.duration_seconds) : null;
        return {
          set_number: s.set_number || idx + 1,
          set_type: (s.set_type as WorkoutSetType) || 'WORKING',
          reps_completed: s.reps_completed || 0,
          weight_used: s.weight_used || 0,
          weight_unit: s.weight_unit || l.volume_unit || 'lb',
          is_completed: s.is_completed !== false,
          rpe: s.rpe ?? null,
          duration_seconds: durSec,
          duration_minutes: durSec != null ? Math.round((durSec / 60) * 10) / 10 : null,
          metrics: { ...(s.metrics || {}) },
        };
      })
    }));

    this.editExercises.set(exercises);
  }

  private formatDateForInput(dateStr: string): string {
    try {
      const d = new Date(dateStr);
      if (isNaN(d.getTime())) return new Date().toISOString().substring(0, 10);
      return d.toISOString().substring(0, 10);
    } catch {
      return new Date().toISOString().substring(0, 10);
    }
  }

  toggleSetCompleted(exIdx: number, setIdx: number): void {
    const list = [...this.editExercises()];
    const ex = list[exIdx];
    if (!ex || !ex.sets[setIdx]) return;
    ex.sets[setIdx].is_completed = !ex.sets[setIdx].is_completed;
    this.editExercises.set(list);
  }

  addSetToExercise(exIdx: number): void {
    const list = [...this.editExercises()];
    const ex = list[exIdx];
    if (!ex) return;

    const lastSet = ex.sets[ex.sets.length - 1];
    const newSetNumber = (ex.sets.length > 0 ? lastSet.set_number : 0) + 1;
    ex.sets.push({
      set_number: newSetNumber,
      set_type: lastSet ? lastSet.set_type : 'WORKING',
      reps_completed: lastSet ? lastSet.reps_completed : 10,
      weight_used: lastSet ? lastSet.weight_used : 0,
      weight_unit: this.editVolumeUnit(),
      is_completed: true,
      rpe: null,
      duration_seconds: lastSet ? (lastSet.duration_seconds ?? null) : (ex.tracking_type === 'DURATION' ? 45 : null),
      duration_minutes: lastSet ? (lastSet.duration_minutes ?? null) : (ex.tracking_type !== 'WEIGHT_REPS' && ex.tracking_type !== 'DURATION' ? 20 : null),
      metrics: lastSet ? { ...(lastSet.metrics || {}) } : {},
    });
    this.editExercises.set(list);
  }

  removeSetFromExercise(exIdx: number, setIdx: number): void {
    const list = [...this.editExercises()];
    const ex = list[exIdx];
    if (!ex) return;
    ex.sets.splice(setIdx, 1);
    ex.sets.forEach((s, i) => (s.set_number = i + 1));
    this.editExercises.set(list);
  }

  async onBodyMapExercisesPicked(list: ExerciseSummary[]): Promise<void> {
    if (!list || list.length === 0) return;
    const unit = this.editVolumeUnit();
    const added: EditableLogExercise[] = [];
    for (const summary of list) {
      const detail = await this.workoutService.getCachedExerciseDetail(summary.id);
      const exName = detail?.name || summary.name;
      const exTarget = detail?.target || summary.target || 'General';
      const exEquip = detail?.equipment || summary.equipment || 'body weight';
      const trackingType = inferTrackingType(exName, exTarget, exEquip);
      const isCardio = trackingType === 'TREADMILL' || trackingType === 'STAIRMASTER' || trackingType === 'CARDIO_DISTANCE';
      added.push({
        exercise_api_id: summary.id,
        is_custom: false,
        exercise_name: exName,
        target_muscle: exTarget,
        secondary_muscles: detail?.secondary_muscles || summary.secondary_muscles || [],
        equipment: exEquip,
        tracking_type: trackingType,
        media_urls: [],
        rest_seconds: isCardio ? 0 : 90,
        notes: null,
        image_url: this.exerciseApi.getMediaUrl(detail?.image || summary.image),
        gif_url: this.exerciseApi.getMediaUrl(detail?.gif_url || summary.gif_url),
        instruction_steps: detail?.instruction_steps || (detail?.instruction ? [detail.instruction] : []),
        sets: isCardio
          ? [{
              set_number: 1,
              set_type: 'WORKING' as WorkoutSetType,
              reps_completed: 0,
              weight_used: 0,
              weight_unit: unit,
              is_completed: true,
              rpe: null,
              duration_seconds: 20 * 60,
              duration_minutes: 20,
              metrics: trackingType === 'TREADMILL'
                ? { incline: 10, speed: 4.5, speed_unit: 'km/h' }
                : trackingType === 'STAIRMASTER'
                  ? { level: 6, floors: 40 }
                  : { distance: null, distance_unit: 'km', level: null },
            }]
          : [1, 2, 3].map((n) => ({
              set_number: n,
              set_type: 'WORKING' as WorkoutSetType,
              reps_completed: trackingType === 'DURATION' ? 0 : 10,
              weight_used: 0,
              weight_unit: unit,
              is_completed: true,
              rpe: null,
              duration_seconds: trackingType === 'DURATION' ? 45 : null,
              duration_minutes: trackingType === 'DURATION' ? 0.8 : null,
              metrics: {},
            })),
      });
    }
    this.editExercises.update((prev) => [...prev, ...added]);
  }

  onCustomExerciseCreated(ex: ActiveSessionExercise): void {
    const unit = this.editVolumeUnit();
    const trackingType = resolveExerciseTrackingType(ex as any);
    const mapped: EditableLogExercise = {
      exercise_api_id: ex.is_custom ? null : (ex.exercise_api_id || null),
      is_custom: ex.is_custom ?? true,
      exercise_name: ex.exercise_name,
      target_muscle: ex.target_muscle || 'General',
      secondary_muscles: ex.secondary_muscles || [],
      equipment: ex.equipment || 'body weight',
      tracking_type: trackingType,
      media_urls: ex.media_urls || [],
      rest_seconds: ex.rest_seconds || 90,
      notes: ex.notes || null,
      image_url: ex.image_url,
      gif_url: ex.gif_url,
      instruction_steps: ex.instruction_steps || [],
      sets: (ex.sets && ex.sets.length > 0 ? ex.sets : [
        { set_number: 1, set_type: 'WORKING' as WorkoutSetType, reps_completed: 10, weight_used: 0, weight_unit: unit, is_completed: true }
      ]).map((s: any, idx) => {
        const durSec = s.duration_seconds != null ? Number(s.duration_seconds) : null;
        return {
          set_number: s.set_number || idx + 1,
          set_type: (s.set_type as WorkoutSetType) || 'WORKING',
          reps_completed: Number(s.reps_completed ?? (trackingType === 'WEIGHT_REPS' ? 10 : 0)),
          weight_used: Number(s.weight_used ?? 0),
          weight_unit: s.weight_unit || unit,
          is_completed: true,
          rpe: s.rpe ?? null,
          duration_seconds: durSec,
          duration_minutes: s.duration_minutes != null ? Number(s.duration_minutes) : (durSec != null ? Math.round((durSec / 60) * 10) / 10 : null),
          metrics: { ...(s.metrics || {}) },
        };
      }),
    };
    this.editExercises.update((prev) => [...prev, mapped]);
  }

  removeExercise(exIdx: number): void {
    const list = [...this.editExercises()];
    list.splice(exIdx, 1);
    this.editExercises.set(list);
  }

  async saveChanges(): Promise<void> {
    const currentLog = this.log();
    if (!currentLog) return;
    if (this.isSaving()) return;

    this.isSaving.set(true);
    this.saveError.set(null);

    try {
      let exercisesToSave = this.editExercises();
      // Failsafe de seguridad: si viene vacío, intentar recuperar del log original o del servicio
      if (exercisesToSave.length === 0) {
        const full = this.workoutService.workoutLogs().find((item) => item.id === currentLog.id);
        const source = (currentLog.exercises && currentLog.exercises.length > 0) ? currentLog.exercises : (full?.exercises || []);
        if (source.length > 0) {
          exercisesToSave = source.map((e) => ({
            exercise_api_id: e.exercise_api_id || null,
            is_custom: e.is_custom ?? true,
            exercise_name: e.exercise_name,
            target_muscle: e.target_muscle,
            secondary_muscles: e.secondary_muscles || [],
            equipment: e.equipment,
            tracking_type: resolveExerciseTrackingType(e as any),
            media_urls: e.media_urls || [],
            rest_seconds: e.rest_seconds || 90,
            notes: e.notes,
            image_url: e.image_url,
            gif_url: e.gif_url,
            instruction_steps: e.instruction_steps,
            sets: (e.sets || []).map((s: any, sIdx) => {
              const durSec = s.duration_seconds != null ? Number(s.duration_seconds) : null;
              return {
                set_number: s.set_number || sIdx + 1,
                set_type: (s.set_type as WorkoutSetType) || 'WORKING',
                reps_completed: s.reps_completed || 0,
                weight_used: s.weight_used || 0,
                weight_unit: s.weight_unit || currentLog.volume_unit || 'lb',
                is_completed: s.is_completed !== false,
                rpe: s.rpe ?? null,
                duration_seconds: durSec,
                duration_minutes: durSec != null ? Math.round((durSec / 60) * 10) / 10 : null,
                metrics: { ...(s.metrics || {}) },
              };
            })
          }));
        }
      }

      // Normalizar duration_seconds desde duration_minutes para ejercicios de cardio
      const normalizedExercises = exercisesToSave.map((ex) => {
        const mode = ex.tracking_type || resolveExerciseTrackingType(ex as any);
        const isCardioMin = mode === 'TREADMILL' || mode === 'STAIRMASTER' || mode === 'CARDIO_DISTANCE';
        return {
          ...ex,
          tracking_type: mode,
          sets: (ex.sets || []).map((s) => {
            const durSec = isCardioMin
              ? (s.duration_minutes != null && s.duration_minutes !== ('' as any)
                  ? Math.round(Number(s.duration_minutes) * 60)
                  : (s.duration_seconds ?? null))
              : (mode === 'DURATION'
                  ? (s.duration_seconds != null && s.duration_seconds !== ('' as any)
                      ? Math.round(Number(s.duration_seconds))
                      : null)
                  : null);
            return {
              ...s,
              duration_seconds: durSec,
              metrics: mode === 'WEIGHT_REPS' || mode === 'DURATION' ? {} : (s.metrics || {}),
            };
          }),
        };
      });

      const updatedLog = await this.workoutService.updateWorkoutLog({
        logId: currentLog.id,
        athleteId: currentLog.athlete_id,
        routineName: currentLog.routine_name || this.editRoutineName().trim() || 'Entrenamiento',
        workoutDate: this.editWorkoutDate(),
        durationMinutes: this.editDurationMinutes(),
        location: this.editLocation().trim() || null,
        notes: this.editNotes().trim() || null,
        volumeUnit: this.editVolumeUnit(),
        exercises: normalizedExercises as any
      });

      this.saved.emit(updatedLog);
      this.visible.set(false);
    } catch (err: any) {
      this.saveError.set(err.message || 'Error al guardar los cambios del entrenamiento.');
    } finally {
      this.isSaving.set(false);
    }
  }

  closeModal(): void {
    this.visible.set(false);
  }
}

