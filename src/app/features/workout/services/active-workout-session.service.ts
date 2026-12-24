import { Injectable, inject, signal, computed, effect } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import { environment } from '../../../../environments/environment';
import { ExerciseApiService } from './exercise-api.service';
import { ExerciseHistorySet, WorkoutSupabaseService } from './workout-supabase.service';
import { ExerciseSummary } from '../models/exercises.models';
import {
  ActiveSessionExercise,
  ActiveSessionSet,
  ExerciseTrackingType,
  WorkoutLog,
  WorkoutRoutine,
  WorkoutSetType,
  inferTrackingType,
  normalizeTrackingType
} from '../models/workout.models';

interface PersistedWorkoutSession {
  athleteId: string;
  planId: string | null;
  routineId: string | null;
  routineName: string;
  routineDescription: string | null;
  bannerUrl?: string | null;
  workoutDateIso: string;
  startedAtMs: number;
  isPaused?: boolean;
  pausedAtMs?: number | null;
  restEndAtMs: number | null;
  restTotalSeconds: number;
  volumeUnit: 'lb' | 'kg';
  exercises: ActiveSessionExercise[];
}

const STORAGE_KEY = 'awakin_active_workout_session';

@Injectable({ providedIn: 'root' })
export class ActiveWorkoutSessionService {
  private readonly exerciseApi = inject(ExerciseApiService);
  private readonly workoutService = inject(WorkoutSupabaseService);
  private readonly http = inject(HttpClient);
  private readonly NOTIF_API_URL = `${environment.apiUrl}/notifications`;
  private readonly ACTIVE_WORKOUT_TAG = 'awakin-active-workout';

  // Estado global de la sesión
  public hasActiveSession = signal<boolean>(false);
  public isDrawerOpen = signal<boolean>(false);

  public athleteId = signal<string>('');
  public planId = signal<string | null>(null);
  public routineId = signal<string | null>(null);
  public sessionName = signal<string>('Entrenamiento');
  public sessionDescription = signal<string | null>(null);
  public bannerUrl = signal<string | null>(null);
  public workoutDate = signal<Date>(new Date());
  public startedAtMs = signal<number>(Date.now());
  public volumeUnit = signal<'lb' | 'kg'>('lb');
  public sessionExercises = signal<ActiveSessionExercise[]>([]);

  // Timers en vivo
  public elapsedSeconds = signal<number>(0);
  public isPaused = signal<boolean>(false);
  private pausedAtMs = signal<number | null>(null);
  public restRemaining = signal<number>(0);
  public restTotal = signal<number>(90);
  public restSoundEnabled = signal<boolean>(this.readRestSoundPref());
  private restEndAtMs = signal<number | null>(null);
  private tickerInterval: any = null;
  private restAudioCtx: AudioContext | null = null;

  constructor() {
    this.restoreFromStorage();

    // Persistir automáticamente cada cambio mientras exista sesión activa
    effect(() => {
      if (!this.hasActiveSession()) return;
      const snapshot: PersistedWorkoutSession = {
        athleteId: this.athleteId(),
        planId: this.planId(),
        routineId: this.routineId(),
        routineName: this.sessionName(),
        routineDescription: this.sessionDescription(),
        bannerUrl: this.bannerUrl(),
        workoutDateIso: this.workoutDate().toISOString(),
        startedAtMs: this.startedAtMs(),
        isPaused: this.isPaused(),
        pausedAtMs: this.pausedAtMs(),
        restEndAtMs: this.restEndAtMs(),
        restTotalSeconds: this.restTotal(),
        volumeUnit: this.volumeUnit(),
        exercises: this.sessionExercises()
      };
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(snapshot));
      } catch (e) {
        console.warn('No se pudo persistir sesión en localStorage:', e);
      }
    });

    // Sincronizar notificación persistente de sesión activa en PWA (Android / Desktop)
    effect(() => {
      const active = this.hasActiveSession();
      // Leer señales clave para actualizar solo en cambios de estado (series, pausa, descanso, título)
      this.completedSetsCount();
      this.totalSetsCount();
      this.isPaused();
      this.restEndAtMs();
      this.sessionName();

      if (active) {
        void this.syncActiveWorkoutNotification();
      } else {
        void this.closeActiveWorkoutNotification();
      }
    });

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', () => {
        if (document.hidden && this.hasActiveSession()) {
          void this.syncActiveWorkoutNotification();
        }
      });
    }

    if (typeof window !== 'undefined') {
      window.addEventListener('awakin:open-active-workout', () => {
        if (this.hasActiveSession()) {
          this.isDrawerOpen.set(true);
        }
      });
    }
  }

  // Métricas en vivo
  public completedSetsCount = computed(() =>
    this.sessionExercises().reduce((acc, ex) => acc + ex.sets.filter((s) => s.is_completed).length, 0)
  );

  public totalSetsCount = computed(() =>
    this.sessionExercises().reduce((acc, ex) => acc + ex.sets.length, 0)
  );

  public liveTotalVolume = computed(() => {
    const unit = this.volumeUnit();
    let total = 0;
    for (const ex of this.sessionExercises()) {
      const mode = ex.tracking_type ? normalizeTrackingType(ex.tracking_type) : 'WEIGHT_REPS';
      if (mode !== 'WEIGHT_REPS') continue;
      for (const s of ex.sets) {
        if (!s.is_completed) continue;
        const w = Number(s.weight_used || 0);
        const r = Number(s.reps_completed || 0);
        const weightInUnit = s.weight_unit === unit ? w : unit === 'kg' ? w * 0.453592 : w * 2.20462;
        total += weightInUnit * r;
      }
    }
    return Math.round(total);
  });

  public liveSetsByMuscle = computed(() => {
    const map: Record<string, number> = {};
    for (const ex of this.sessionExercises()) {
      const count = ex.sets.filter((s) => s.is_completed).length;
      if (count > 0) {
        const key = (ex.target_muscle || 'general').toLowerCase().trim();
        map[key] = (map[key] || 0) + count;
      }
    }
    return Object.entries(map).map(([muscle, sets]) => ({ muscle, sets }));
  });

  public formattedElapsed = computed(() => {
    const sec = this.elapsedSeconds();
    const hrs = Math.floor(sec / 3600);
    const mins = Math.floor((sec % 3600) / 60);
    const rem = sec % 60;
    if (hrs > 0) {
      return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
    }
    return `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
  });

  public formattedRest = computed(() => {
    const sec = this.restRemaining();
    const mins = Math.floor(sec / 60);
    const rem = sec % 60;
    return `${mins}:${String(rem).padStart(2, '0')}`;
  });

  /**
   * Inicia una nueva sesión o reabre la existente si el usuario ya tenía una abierta
   */
  public startSession(params: {
    athleteId: string;
    planId?: string | null;
    routine?: WorkoutRoutine | null;
    workoutDate?: Date;
  }): void {
    // Si ya hay una sesión activa, simplemente reabrir el drawer sin borrar progreso
    if (this.hasActiveSession()) {
      this.isDrawerOpen.set(true);
      return;
    }

    const r = params.routine || null;
    this.athleteId.set(params.athleteId);
    this.planId.set(params.planId || null);
    this.routineId.set(r?.id || null);
    this.workoutDate.set(params.workoutDate || new Date());
    this.startedAtMs.set(Date.now());
    this.isPaused.set(false);
    this.pausedAtMs.set(null);
    this.restEndAtMs.set(null);
    this.restRemaining.set(0);
    this.elapsedSeconds.set(0);

    if (r) {
      this.sessionName.set(r.name);
      this.sessionDescription.set(r.description || null);
      this.bannerUrl.set(r.banner_url || null);

      const mapped: ActiveSessionExercise[] = r.exercises.map((ex, idx) => {
        const detail = ex.apiDetail;
        const resolvedName = ex.exercise_name || detail?.name || `Ejercicio ${ex.exercise_api_id || idx + 1}`;
        const resolvedTarget = ex.target_muscle || detail?.target || 'general';
        const resolvedEquip = ex.equipment || detail?.equipment || 'body weight';
        const trackingType: ExerciseTrackingType = ex.tracking_type
          ? normalizeTrackingType(ex.tracking_type)
          : inferTrackingType(resolvedName, resolvedTarget, resolvedEquip);

        const sets: ActiveSessionSet[] = (ex.sets && ex.sets.length > 0
          ? ex.sets
          : [{ id: '', routine_exercise_id: ex.id, set_number: 1, set_type: 'WORKING' as WorkoutSetType, target_reps: '10', weight_unit: 'lb' as const }]
        ).map((s) => {
          const parsedReps = parseInt(String(s.target_reps || '10').split('-')[0], 10) || 10;
          const durSec = s.duration_seconds != null ? Number(s.duration_seconds) : null;
          return {
            set_number: s.set_number,
            set_type: s.set_type || 'WORKING',
            target_reps: s.target_reps || '10',
            reps_completed: trackingType === 'WEIGHT_REPS' ? parsedReps : 0,
            weight_used: trackingType === 'WEIGHT_REPS' ? Number(s.target_weight || 0) : 0,
            weight_unit: s.weight_unit || 'lb',
            is_completed: false,
            duration_seconds: durSec,
            duration_minutes: durSec != null ? Math.round((durSec / 60) * 10) / 10 : null,
            metrics: s.metrics && typeof s.metrics === 'object' ? { ...s.metrics } : {}
          };
        });

        return this.attachLocalPreviousToExercise({
          tempId: ex.id || `ex_${idx}`,
          exercise_api_id: ex.exercise_api_id || null,
          is_custom: ex.is_custom,
          exercise_name: resolvedName,
          target_muscle: resolvedTarget,
          secondary_muscles: ex.secondary_muscles?.length ? ex.secondary_muscles : (detail?.secondary_muscles || []),
          equipment: resolvedEquip,
          tracking_type: trackingType,
          image_url: detail?.image ? this.exerciseApi.getMediaUrl(detail.image) : undefined,
          gif_url: detail?.gif_url ? this.exerciseApi.getMediaUrl(detail.gif_url) : undefined,
          instruction_steps: detail?.instruction_steps || (detail?.instruction ? [detail.instruction] : []),
          media_urls: ex.media_urls || [],
          rest_seconds: ex.rest_seconds || 90,
          notes: ex.notes || null,
          group_id: ex.group_id || null,
          group_title: ex.group_title || null,
          group_rest_seconds: ex.group_rest_seconds ?? null,
          sets
        });
      });

      this.sessionExercises.set(mapped);
      void this.hydrateMissingExerciseHistory(params.athleteId, mapped);
      void this.hydrateMissingExerciseDetails(mapped);
    } else {
      this.sessionName.set('Entrenamiento Libre');
      this.sessionDescription.set('Sesión personalizada sin plantilla');
      this.bannerUrl.set(null);
      this.sessionExercises.set([]);
    }

    this.hasActiveSession.set(true);
    this.isDrawerOpen.set(true);
    this.startTicker();
  }

  public minimizeDrawer(): void {
    this.isDrawerOpen.set(false);
  }

  public reopenDrawer(): void {
    if (this.hasActiveSession()) {
      this.isDrawerOpen.set(true);
    }
  }

  /**
   * Única vía explícita para descartar/cancelar la sesión activa sin guardar
   */
  public cancelSession(): void {
    this.clearSessionState();
  }

  /**
   * Guarda el entrenamiento en Supabase y cierra la sesión activa
   */
  public async finishAndSaveSession(params: {
    durationMinutes: number;
    location?: string | null;
    notes?: string | null;
    photoFile?: File | null;
  }): Promise<WorkoutLog> {
    const normalizedExercises = this.sessionExercises().map((ex) => {
      const mode = ex.tracking_type ? normalizeTrackingType(ex.tracking_type) : 'WEIGHT_REPS';
      const isCardioMin = mode === 'TREADMILL' || mode === 'STAIRMASTER' || mode === 'CARDIO_DISTANCE';
      return {
        ...ex,
        tracking_type: mode,
        sets: ex.sets.map((s) => {
          const durSec = isCardioMin
            ? (s.duration_minutes != null && s.duration_minutes !== ('' as any) ? Math.round(Number(s.duration_minutes) * 60) : (s.duration_seconds ?? null))
            : (mode === 'DURATION'
              ? (s.duration_seconds != null && s.duration_seconds !== ('' as any) ? Math.round(Number(s.duration_seconds)) : null)
              : null);
          return {
            ...s,
            duration_seconds: durSec,
            metrics: mode === 'WEIGHT_REPS' || mode === 'DURATION' ? {} : (s.metrics || {})
          };
        })
      };
    });

    const saved = await this.workoutService.saveWorkoutLog({
      athleteId: this.athleteId(),
      planId: this.planId(),
      routineId: this.routineId(),
      routineName: this.sessionName(),
      routineDescription: this.sessionDescription(),
      workoutDate: this.workoutDate(),
      durationMinutes: params.durationMinutes,
      location: params.location,
      notes: params.notes,
      photoFile: params.photoFile,
      volumeUnit: this.volumeUnit(),
      exercises: normalizedExercises
    });

    this.clearSessionState();
    return saved;
  }

  public pauseTimer(): void {
    if (this.isPaused()) return;
    this.pausedAtMs.set(Date.now());
    this.isPaused.set(true);
  }

  public resumeTimer(): void {
    if (!this.isPaused()) return;
    const now = Date.now();
    const pausedSince = this.pausedAtMs();
    if (pausedSince != null) {
      const pausedDelta = Math.max(0, now - pausedSince);
      this.startedAtMs.update((s) => s + pausedDelta);
    }
    this.pausedAtMs.set(null);
    this.isPaused.set(false);
    this.updateTimers();
  }

  public togglePause(): void {
    if (!this.isPaused()) {
      this.pauseTimer();
    } else {
      this.resumeTimer();
    }
  }

  public setElapsedSeconds(totalSeconds: number): void {
    const clamped = Math.max(0, Math.round(Number(totalSeconds) || 0));
    const refNow = this.isPaused() ? (this.pausedAtMs() || Date.now()) : Date.now();
    this.startedAtMs.set(refNow - clamped * 1000);
    this.elapsedSeconds.set(clamped);
  }

  public updateSetWeight(exIndex: number, setIndex: number, rawWeight: number | string | null): void {
    const parsed = rawWeight === '' || rawWeight === null || rawWeight === undefined ? 0 : Number(rawWeight);
    const weight = Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;

    this.sessionExercises.update((list) =>
      list.map((ex, i) => {
        if (i !== exIndex) return ex;
        const sets = ex.sets.map((s, j) => {
          if (j === setIndex) {
            return { ...s, weight_used: weight, _manualWeightEdited: true };
          }
          // Si se edita la Serie 1, propagar dinámicamente a las series siguientes no completadas ni editadas manualmente
          if (setIndex === 0 && j > 0 && !s.is_completed && !s._manualWeightEdited) {
            return { ...s, weight_used: weight };
          }
          return s;
        });
        return { ...ex, sets };
      })
    );
  }

  public updateSetReps(exIndex: number, setIndex: number, rawReps: number | string | null): void {
    const parsed = rawReps === '' || rawReps === null || rawReps === undefined ? 0 : Math.round(Number(rawReps));
    const reps = Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;

    this.sessionExercises.update((list) =>
      list.map((ex, i) => {
        if (i !== exIndex) return ex;
        const sets = ex.sets.map((s, j) => {
          if (j === setIndex) {
            return { ...s, reps_completed: reps, _manualRepsEdited: true };
          }
          if (setIndex === 0 && j > 0 && !s.is_completed && !s._manualRepsEdited) {
            return { ...s, reps_completed: reps };
          }
          return s;
        });
        return { ...ex, sets };
      })
    );
  }

  /**
   * Copia explícitamente los valores de la sesión anterior (placeholder) a la serie actual.
   */
  public applyPreviousToSet(exIndex: number, setIndex: number): void {
    this.sessionExercises.update((list) =>
      list.map((ex, i) => {
        if (i !== exIndex) return ex;
        const target = ex.sets[setIndex];
        if (!target) return ex;
        const hasPrevWeight = target.prev_weight !== undefined && target.prev_weight !== null;
        const hasPrevReps = target.prev_reps !== undefined && target.prev_reps !== null && target.prev_reps > 0;
        if (!hasPrevWeight && !hasPrevReps) return ex;

        const nextWeight = hasPrevWeight ? Number(target.prev_weight) : target.weight_used;
        const nextReps = hasPrevReps ? Number(target.prev_reps) : target.reps_completed;

        const sets = ex.sets.map((s, j) => {
          if (j === setIndex) {
            return {
              ...s,
              weight_used: nextWeight,
              reps_completed: nextReps,
              _manualWeightEdited: hasPrevWeight ? true : s._manualWeightEdited,
              _manualRepsEdited: hasPrevReps ? true : s._manualRepsEdited,
            };
          }
          return s;
        });
        return { ...ex, sets };
      })
    );
  }

  public nextSupersetPrompt = signal<{
    groupLabel: string;
    toIndex: number;
    toCode: string;
    toName: string;
  } | null>(null);

  public lastAutoAdvanceTarget = signal<{ toIndex: number; ts: number } | null>(null);

  public dismissNextSupersetPrompt(): void {
    this.nextSupersetPrompt.set(null);
  }

  public sessionGroupMeta = computed(() => {
    const list = this.sessionExercises();
    const counts = new Map<string, number>();
    const letters = new Map<string, string>();
    let letterIdx = 0;
    for (const ex of list) {
      if (ex.group_id) {
        counts.set(ex.group_id, (counts.get(ex.group_id) || 0) + 1);
        if (!letters.has(ex.group_id)) {
          letters.set(ex.group_id, String.fromCharCode(65 + (letterIdx % 26)));
          letterIdx++;
        }
      }
    }
    const seenIndex = new Map<string, number>();
    return list.map((ex, i) => {
      const gid = ex.group_id || null;
      if (!gid || (counts.get(gid) || 0) < 2) {
        return {
          isGrouped: false,
          isFirstInGroup: false,
          isLastInGroup: false,
          groupSize: 1,
          groupLabel: '',
          groupLetter: '',
          itemCode: '',
          borderClass: '',
          badgeClass: '',
        };
      }
      const size = counts.get(gid) || 1;
      const letter = letters.get(gid) || 'A';
      const pos = (seenIndex.get(gid) || 0) + 1;
      seenIndex.set(gid, pos);
      const prevGid = i > 0 ? list[i - 1]?.group_id : null;
      const nextGid = i < list.length - 1 ? list[i + 1]?.group_id : null;
      const groupLabel = size === 2 ? 'BISERIE' : size === 3 ? 'TRISERIE' : 'CIRCUITO';
      const borderClass = 'border-l-4 border-l-kin-primary';
      const badgeClass = 'bg-kin-primary text-white';
      return {
        isGrouped: true,
        isFirstInGroup: prevGid !== gid,
        isLastInGroup: nextGid !== gid,
        groupSize: size,
        groupLabel,
        groupLetter: letter,
        itemCode: `${letter}${pos}`,
        borderClass,
        badgeClass,
      };
    });
  });

  // Gestión de series y ejercicios
  public toggleSetCompleted(exIndex: number, setIndex: number): void {
    const currentList = this.sessionExercises();
    const targetEx = currentList[exIndex];
    const targetSet = targetEx?.sets?.[setIndex];
    const willComplete = targetSet ? !targetSet.is_completed : false;

    if (willComplete && targetEx) {
      const gid = targetEx.group_id || null;
      const meta = this.sessionGroupMeta();
      const myMeta = meta[exIndex];
      const hasMorePendingInSelf = (targetEx.sets || []).some((s, j) => j !== setIndex && !s.is_completed);

      // Helper: busca el siguiente ejercicio/bloque de la rutina con series pendientes (primero hacia adelante, luego desde el inicio)
      const findNextPendingOverall = (excludeGroupId?: string | null): number => {
        const after = currentList.findIndex(
          (e, idx) =>
            idx > exIndex &&
            (!excludeGroupId || e.group_id !== excludeGroupId) &&
            (e.sets || []).some((s) => !s.is_completed)
        );
        if (after >= 0) return after;
        return currentList.findIndex(
          (e, idx) =>
            idx < exIndex &&
            (!excludeGroupId || e.group_id !== excludeGroupId) &&
            (e.sets || []).some((s) => !s.is_completed)
        );
      };

      if (gid && myMeta?.isGrouped) {
        const groupIndices = currentList
          .map((e, i) => (e.group_id === gid ? i : -1))
          .filter((i) => i >= 0);
        const posInGroup = groupIndices.indexOf(exIndex);
        const circularCandidates =
          posInGroup >= 0
            ? [...groupIndices.slice(posInGroup + 1), ...groupIndices.slice(0, posInGroup)]
            : groupIndices.filter((i) => i !== exIndex);

        const nextIdxInGroup =
          circularCandidates.find((idx) => (currentList[idx]?.sets || []).some((s) => !s.is_completed)) ?? -1;

        if (nextIdxInGroup >= 0) {
          this.nextSupersetPrompt.set({
            groupLabel: `${myMeta.groupLabel} ${myMeta.groupLetter}`,
            toIndex: nextIdxInGroup,
            toCode: meta[nextIdxInGroup]?.itemCode || '',
            toName: currentList[nextIdxInGroup].exercise_name,
          });
          this.lastAutoAdvanceTarget.set({ toIndex: nextIdxInGroup, ts: Date.now() });
          // Si completamos el último del circuito y volvemos al inicio de la siguiente ronda, iniciar descanso de ronda
          if (nextIdxInGroup < exIndex) {
            this.startRestTimer(targetEx.group_rest_seconds ?? targetEx.rest_seconds ?? 90);
          }
        } else if (!hasMorePendingInSelf) {
          // Bloque 100% completado: iniciar descanso y avanzar al siguiente ejercicio/bloque de la rutina
          this.nextSupersetPrompt.set(null);
          this.startRestTimer(targetEx.group_rest_seconds ?? targetEx.rest_seconds ?? 90);
          const nextOverall = findNextPendingOverall(gid);
          if (nextOverall >= 0) {
            this.lastAutoAdvanceTarget.set({ toIndex: nextOverall, ts: Date.now() });
          }
        } else {
          // Solo queda este mismo ejercicio pendiente en el bloque: descanso y permanecer aquí
          this.nextSupersetPrompt.set(null);
          this.startRestTimer(targetEx.group_rest_seconds ?? targetEx.rest_seconds ?? 90);
        }
      } else {
        this.nextSupersetPrompt.set(null);
        this.startRestTimer(targetEx.rest_seconds || 90);
        // Ejercicio normal: cuando termina su última serie, avanzar al siguiente ejercicio/bloque
        if (!hasMorePendingInSelf) {
          const nextOverall = findNextPendingOverall(null);
          if (nextOverall >= 0) {
            this.lastAutoAdvanceTarget.set({ toIndex: nextOverall, ts: Date.now() });
          }
        }
      }
    }

    this.sessionExercises.update((list) =>
      list.map((ex, i) => {
        if (i !== exIndex) return ex;
        const sets = ex.sets.map((s, j) => {
          if (j !== setIndex) return s;
          const nextCompleted = !s.is_completed;
          if (nextCompleted) {
            const adoptedWeight =
              !s._manualWeightEdited && s.weight_used === 0 && s.prev_weight != null && s.prev_weight > 0
                ? s.prev_weight
                : s.weight_used;
            const adoptedReps =
              !s._manualRepsEdited && s.prev_reps != null && s.prev_reps > 0
                ? s.prev_reps
                : s.reps_completed;
            return {
              ...s,
              weight_used: adoptedWeight,
              reps_completed: adoptedReps,
              is_completed: true,
            };
          }
          return { ...s, is_completed: false };
        });
        return { ...ex, sets };
      })
    );
  }

  public addSet(exIndex: number): void {
    this.sessionExercises.update((list) =>
      list.map((ex, i) => {
        if (i !== exIndex) return ex;
        const lastSet = ex.sets[ex.sets.length - 1];
        const newSet: ActiveSessionSet = {
          set_number: ex.sets.length + 1,
          set_type: 'WORKING',
          target_reps: lastSet?.target_reps || '10',
          reps_completed: lastSet?.reps_completed ?? 10,
          weight_used: lastSet?.weight_used ?? 0,
          weight_unit: lastSet?.weight_unit || this.volumeUnit(),
          is_completed: false,
          duration_seconds: lastSet?.duration_seconds ?? null,
          duration_minutes: lastSet?.duration_minutes ?? null,
          metrics: lastSet?.metrics ? { ...lastSet.metrics } : {}
        };
        return { ...ex, sets: [...ex.sets, newSet] };
      })
    );
  }

  public removeSet(exIndex: number, setIndex: number): void {
    this.sessionExercises.update((list) =>
      list.map((ex, i) => {
        if (i !== exIndex || ex.sets.length <= 1) return ex;
        const filtered = ex.sets
          .filter((_, j) => j !== setIndex)
          .map((s, idx) => ({ ...s, set_number: idx + 1 }));
        return { ...ex, sets: filtered };
      })
    );
  }

  public removeExercise(exIndex: number): void {
    this.sessionExercises.update((list) => list.filter((_, i) => i !== exIndex));
  }

  public moveExercise(exIndex: number, delta: number): void {
    this.sessionExercises.update((list) => {
      const target = exIndex + delta;
      if (target < 0 || target >= list.length) return list;
      const next = [...list];
      [next[exIndex], next[target]] = [next[target], next[exIndex]];
      return next;
    });
  }

  public addExercise(ex: ActiveSessionExercise): void {
    this.sessionExercises.update((list) => [...list, ex]);
  }

  public touchExercises(): void {
    this.sessionExercises.update((list) => [...list]);
  }

  public async addLibraryExercise(summary: ExerciseSummary): Promise<void> {
    const detail = await this.workoutService.getCachedExerciseDetail(summary.id);
    const resolvedName = detail?.name || summary.name;
    const resolvedTarget = detail?.target || summary.target;
    const resolvedEquip = detail?.equipment || summary.equipment;
    const trackingType = inferTrackingType(resolvedName, resolvedTarget, resolvedEquip);
    const isCardio = trackingType === 'TREADMILL' || trackingType === 'STAIRMASTER' || trackingType === 'CARDIO_DISTANCE';

    const sets: ActiveSessionSet[] = isCardio
      ? [{
        set_number: 1,
        set_type: 'WORKING',
        target_reps: '',
        reps_completed: 0,
        weight_used: 0,
        weight_unit: this.volumeUnit(),
        is_completed: false,
        duration_seconds: 20 * 60,
        duration_minutes: 20,
        metrics: trackingType === 'TREADMILL'
          ? { incline: 10, speed: 4.5, speed_unit: 'km/h' }
          : trackingType === 'STAIRMASTER'
            ? { level: 6, floors: 40 }
            : { distance: null, distance_unit: 'km', level: null }
      }]
      : trackingType === 'DURATION'
        ? [1, 2, 3].map((n) => ({
          set_number: n,
          set_type: 'WORKING' as WorkoutSetType,
          target_reps: '',
          reps_completed: 0,
          weight_used: 0,
          weight_unit: this.volumeUnit(),
          is_completed: false,
          duration_seconds: 45,
          duration_minutes: 0.8,
          metrics: {}
        }))
        : [1, 2, 3].map((n) => ({
          set_number: n,
          set_type: 'WORKING' as WorkoutSetType,
          target_reps: '10-12',
          reps_completed: 10,
          weight_used: 0,
          weight_unit: this.volumeUnit(),
          is_completed: false,
          metrics: {}
        }));

    const ex: ActiveSessionExercise = this.attachLocalPreviousToExercise({
      tempId: `lib_${summary.id}_${Date.now()}`,
      exercise_api_id: summary.id,
      is_custom: false,
      exercise_name: resolvedName,
      target_muscle: resolvedTarget,
      secondary_muscles: detail?.secondary_muscles || summary.secondary_muscles || [],
      equipment: resolvedEquip,
      tracking_type: trackingType,
      image_url: this.exerciseApi.getMediaUrl(detail?.image || summary.image),
      gif_url: this.exerciseApi.getMediaUrl(detail?.gif_url || summary.gif_url),
      instruction_steps: detail?.instruction_steps || (detail?.instruction ? [detail.instruction] : []),
      media_urls: [],
      rest_seconds: isCardio ? 0 : 90,
      notes: null,
      sets
    });
    this.addExercise(ex);
    if (this.athleteId()) {
      void this.hydrateMissingExerciseHistory(this.athleteId(), [ex]);
    }
  }

  public async replaceExerciseWithLibrary(exIndex: number, summary: ExerciseSummary): Promise<void> {
    const currentList = this.sessionExercises();
    const oldEx = currentList[exIndex];
    if (!oldEx) return;

    const detail = await this.workoutService.getCachedExerciseDetail(summary.id);
    const resolvedName = detail?.name || summary.name;
    const resolvedTarget = detail?.target || summary.target;
    const resolvedEquip = detail?.equipment || summary.equipment;
    const newTrackingType = inferTrackingType(resolvedName, resolvedTarget, resolvedEquip);
    const oldTrackingType = oldEx.tracking_type ? normalizeTrackingType(oldEx.tracking_type) : 'WEIGHT_REPS';
    const isCardio = newTrackingType === 'TREADMILL' || newTrackingType === 'STAIRMASTER' || newTrackingType === 'CARDIO_DISTANCE';

    let nextSets: ActiveSessionSet[];
    if (newTrackingType === oldTrackingType && oldEx.sets.length > 0) {
      // Conservar estructura de series del ejercicio original, reiniciando check de completado
      nextSets = oldEx.sets.map((s, idx) => ({
        ...s,
        set_number: idx + 1,
        is_completed: false,
        metrics: s.metrics ? { ...s.metrics } : {}
      }));
    } else if (isCardio) {
      nextSets = [{
        set_number: 1,
        set_type: 'WORKING',
        target_reps: '',
        reps_completed: 0,
        weight_used: 0,
        weight_unit: this.volumeUnit(),
        is_completed: false,
        duration_seconds: 20 * 60,
        duration_minutes: 20,
        metrics: newTrackingType === 'TREADMILL'
          ? { incline: 10, speed: 4.5, speed_unit: 'km/h' }
          : newTrackingType === 'STAIRMASTER'
            ? { level: 6, floors: 40 }
            : { distance: null, distance_unit: 'km', level: null }
      }];
    } else if (newTrackingType === 'DURATION') {
      const count = Math.max(1, oldEx.sets.length || 3);
      nextSets = Array.from({ length: count }, (_, idx) => ({
        set_number: idx + 1,
        set_type: 'WORKING' as WorkoutSetType,
        target_reps: '',
        reps_completed: 0,
        weight_used: 0,
        weight_unit: this.volumeUnit(),
        is_completed: false,
        duration_seconds: 45,
        duration_minutes: 0.8,
        metrics: {}
      }));
    } else {
      const count = Math.max(1, oldEx.sets.length || 3);
      nextSets = Array.from({ length: count }, (_, idx) => ({
        set_number: idx + 1,
        set_type: 'WORKING' as WorkoutSetType,
        target_reps: '10-12',
        reps_completed: 10,
        weight_used: 0,
        weight_unit: this.volumeUnit(),
        is_completed: false,
        metrics: {}
      }));
    }

    const replaced: ActiveSessionExercise = this.attachLocalPreviousToExercise({
      tempId: `rep_${summary.id}_${Date.now()}`,
      exercise_api_id: summary.id,
      is_custom: false,
      exercise_name: resolvedName,
      target_muscle: resolvedTarget,
      secondary_muscles: detail?.secondary_muscles || summary.secondary_muscles || [],
      equipment: resolvedEquip,
      tracking_type: newTrackingType,
      image_url: this.exerciseApi.getMediaUrl(detail?.image || summary.image),
      gif_url: this.exerciseApi.getMediaUrl(detail?.gif_url || summary.gif_url),
      instruction_steps: detail?.instruction_steps || (detail?.instruction ? [detail.instruction] : []),
      media_urls: [],
      rest_seconds: isCardio ? 0 : (oldEx.rest_seconds || 90),
      notes: oldEx.notes || null,
      sets: nextSets
    });

    this.sessionExercises.update((list) =>
      list.map((item, idx) => (idx === exIndex ? replaced : item))
    );
    if (this.athleteId()) {
      void this.hydrateMissingExerciseHistory(this.athleteId(), [replaced]);
    }
  }

  // Control de descanso
  public toggleRestSound(): void {
    const next = !this.restSoundEnabled();
    this.restSoundEnabled.set(next);
    try {
      localStorage.setItem('awakin_rest_sound_enabled', next ? '1' : '0');
    } catch {
      // Ignorar errores de almacenamiento
    }
    if (next) {
      this.unlockRestAudio();
    }
  }

  private readRestSoundPref(): boolean {
    try {
      return localStorage.getItem('awakin_rest_sound_enabled') !== '0';
    } catch {
      return true;
    }
  }

  private getOrCreateAudioContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    const Ctx = (window as any).AudioContext || (window as any).webkitAudioContext;
    if (!Ctx) return null;
    if (!this.restAudioCtx || this.restAudioCtx.state === 'closed') {
      this.restAudioCtx = new Ctx();
    }
    return this.restAudioCtx;
  }

  private unlockRestAudio(): void {
    if (!this.restSoundEnabled()) return;
    try {
      const ctx = this.getOrCreateAudioContext();
      if (!ctx) return;
      if (ctx.state === 'suspended') {
        void ctx.resume();
      }
      // Pulso silencioso de 1 sample para desbloquear audio en iOS/Android
      const buffer = ctx.createBuffer(1, 1, 22050);
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.connect(ctx.destination);
      source.start(0);
    } catch {
      // Ignorar si el navegador restringe audio
    }
  }

  private notifyRestComplete(): void {
    try {
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        navigator.vibrate([180, 90, 180, 90, 260]);
      }
    } catch {
      // Ignorar si no soporta vibración
    }

    if (!this.restSoundEnabled()) return;
    try {
      const ctx = this.getOrCreateAudioContext();
      if (!ctx) return;
      const playChime = () => {
        const now = ctx.currentTime;
        const notes = [
          { freq: 880, start: 0, dur: 0.14 },
          { freq: 880, start: 0.18, dur: 0.14 },
          { freq: 1318.5, start: 0.36, dur: 0.28 },
        ];
        for (const n of notes) {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = 'triangle';
          osc.frequency.setValueAtTime(n.freq, now + n.start);
          gain.gain.setValueAtTime(0.0001, now + n.start);
          gain.gain.exponentialRampToValueAtTime(0.28, now + n.start + 0.015);
          gain.gain.exponentialRampToValueAtTime(0.0001, now + n.start + n.dur);
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start(now + n.start);
          osc.stop(now + n.start + n.dur + 0.02);
        }
      };

      if (ctx.state === 'suspended') {
        void ctx.resume().then(playChime).catch(() => {});
      } else {
        playChime();
      }
    } catch {
      // Ignorar errores de audio
    }
  }

  public startRestTimer(seconds: number): void {
    if (seconds <= 0) return;
    this.unlockRestAudio();
    this.restTotal.set(seconds);
    this.restEndAtMs.set(Date.now() + seconds * 1000);
    this.restRemaining.set(seconds);
    void this.scheduleRestPushNotification(seconds);
  }

  public adjustRest(deltaSeconds: number): void {
    const currentEnd = this.restEndAtMs();
    if (!currentEnd) return;
    const nextEnd = currentEnd + deltaSeconds * 1000;
    if (nextEnd <= Date.now()) {
      this.skipRest();
    } else {
      const rem = Math.ceil((nextEnd - Date.now()) / 1000);
      this.restEndAtMs.set(nextEnd);
      this.restRemaining.set(rem);
      void this.scheduleRestPushNotification(rem);
    }
  }

  public skipRest(): void {
    this.restEndAtMs.set(null);
    this.restRemaining.set(0);
    void this.cancelRestPushNotification();
  }

  private startTicker(): void {
    this.stopTicker();
    this.updateTimers();
    this.tickerInterval = setInterval(() => this.updateTimers(), 1000);
  }

  private stopTicker(): void {
    if (this.tickerInterval) {
      clearInterval(this.tickerInterval);
      this.tickerInterval = null;
    }
  }

  private updateTimers(): void {
    const now = Date.now();
    if (!this.isPaused()) {
      this.elapsedSeconds.set(Math.max(0, Math.floor((now - this.startedAtMs()) / 1000)));
    } else if (this.pausedAtMs() != null) {
      this.elapsedSeconds.set(Math.max(0, Math.floor((this.pausedAtMs()! - this.startedAtMs()) / 1000)));
    }

    const restEnd = this.restEndAtMs();
    if (restEnd) {
      const rem = Math.ceil((restEnd - now) / 1000);
      if (rem <= 0) {
        this.restEndAtMs.set(null);
        this.restRemaining.set(0);
        this.notifyRestComplete();
        void this.cancelRestPushNotification();
      } else {
        this.restRemaining.set(rem);
      }
    }
  }

  private restoreFromStorage(): void {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw) as PersistedWorkoutSession;
      if (!parsed || !parsed.athleteId || !parsed.startedAtMs) return;

      this.athleteId.set(parsed.athleteId);
      this.planId.set(parsed.planId || null);
      this.routineId.set(parsed.routineId || null);
      this.sessionName.set(parsed.routineName || 'Entrenamiento');
      this.sessionDescription.set(parsed.routineDescription || null);
      this.bannerUrl.set(parsed.bannerUrl || null);
      this.workoutDate.set(parsed.workoutDateIso ? new Date(parsed.workoutDateIso) : new Date());
      this.startedAtMs.set(parsed.startedAtMs);
      this.isPaused.set(Boolean(parsed.isPaused));
      this.pausedAtMs.set(parsed.pausedAtMs ?? null);
      this.restEndAtMs.set(parsed.restEndAtMs || null);
      this.restTotal.set(parsed.restTotalSeconds || 90);
      this.volumeUnit.set(parsed.volumeUnit || 'lb');
      this.sessionExercises.set(parsed.exercises || []);
      if (parsed.exercises?.length) {
        void this.hydrateMissingExerciseDetails(parsed.exercises);
      }

      this.hasActiveSession.set(true);
      this.isDrawerOpen.set(false); // Al recargar app, aparece minimizada encima del navbar bottom
      this.startTicker();
    } catch (e) {
      console.warn('Error restaurando sesión activa:', e);
    }
  }

  private clearSessionState(): void {
    this.stopTicker();
    this.hasActiveSession.set(false);
    this.isDrawerOpen.set(false);
    this.sessionName.set('Entrenamiento');
    this.sessionDescription.set(null);
    this.bannerUrl.set(null);
    this.sessionExercises.set([]);
    this.restEndAtMs.set(null);
    this.restRemaining.set(0);
    this.elapsedSeconds.set(0);
    this.isPaused.set(false);
    this.pausedAtMs.set(null);
    localStorage.removeItem(STORAGE_KEY);
    void this.closeActiveWorkoutNotification();
    void this.cancelRestPushNotification();
  }

  private async syncActiveWorkoutNotification(): Promise<void> {
    if (
      typeof window === 'undefined' ||
      typeof Notification === 'undefined' ||
      Notification.permission !== 'granted' ||
      !('serviceWorker' in navigator)
    ) {
      return;
    }

    try {
      const reg = await navigator.serviceWorker.ready;
      if (!reg || !this.hasActiveSession()) return;

      const completed = this.completedSetsCount();
      const total = this.totalSetsCount();
      const titleBase = this.sessionName() || 'Entrenamiento';
      const title = this.isPaused() ? `⏸️ ${titleBase} (En pausa)` : `🏋️ ${titleBase}`;

      const restEnd = this.restEndAtMs();
      let statusLine = 'Entrenamiento en curso · Toca para volver';
      if (this.isPaused()) {
        statusLine = 'Sesión en pausa · Toca para reanudar';
      } else if (restEnd && restEnd > Date.now()) {
        const remSec = Math.max(1, Math.ceil((restEnd - Date.now()) / 1000));
        const endStr = new Date(restEnd).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
        statusLine = `Descanso ${this.formatSecShort(remSec)} (hasta ${endStr})`;
      }

      const body = `${completed}/${total} series · ${statusLine}`;
      const targetUrl = '/workout?openSession=1';
      const baseOptions: NotificationOptions = {
        body,
        icon: '/icons/icon-192x192.png',
        badge: '/icons/icon-72x72.png',
        tag: this.ACTIVE_WORKOUT_TAG,
        silent: true,
        requireInteraction: true,
        data: {
          url: targetUrl,
          openActiveWorkout: true,
          onActionClick: {
            default: { operation: 'navigateLastFocusedOrOpen', url: targetUrl },
            open: { operation: 'navigateLastFocusedOrOpen', url: targetUrl },
          },
        },
      };

      try {
        await reg.showNotification(title, {
          ...baseOptions,
          renotify: false,
          actions: [{ action: 'open', title: 'Volver al entreno' }],
        } as NotificationOptions);
      } catch {
        await reg.showNotification(title, baseOptions);
      }
    } catch {
      // Ignorar si el navegador no soporta showNotification desde SW
    }
  }

  private async closeActiveWorkoutNotification(): Promise<void> {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
    try {
      const reg = await navigator.serviceWorker.ready;
      const existing = await reg.getNotifications({ tag: this.ACTIVE_WORKOUT_TAG });
      for (const n of existing) {
        n.close();
      }
    } catch {
      // Ignorar
    }
  }

  private formatSecShort(sec: number): string {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${m}:${String(s).padStart(2, '0')}`;
  }

  private getActiveExerciseName(): string | null {
    const list = this.sessionExercises();
    const pending = list.find((ex) => ex.sets.some((s) => !s.is_completed));
    return pending?.exercise_name || list[0]?.exercise_name || null;
  }

  private async scheduleRestPushNotification(delaySeconds: number): Promise<void> {
    const athleteId = this.athleteId();
    if (
      !athleteId ||
      delaySeconds < 1 ||
      typeof Notification === 'undefined' ||
      Notification.permission !== 'granted'
    ) {
      return;
    }
    try {
      await firstValueFrom(
        this.http.post(`${this.NOTIF_API_URL}/workout-rest/schedule`, {
          athlete_id: athleteId,
          delay_seconds: Math.min(1800, Math.max(1, Math.round(delaySeconds))),
          routine_name: this.sessionName() || 'Entrenamiento',
          exercise_name: this.getActiveExerciseName(),
        })
      );
    } catch {
      // Ignorar si está offline o falla red
    }
  }

  private async cancelRestPushNotification(): Promise<void> {
    const athleteId = this.athleteId();
    if (!athleteId) return;
    try {
      await firstValueFrom(
        this.http.post(`${this.NOTIF_API_URL}/workout-rest/cancel`, {
          athlete_id: athleteId,
        })
      );
    } catch {
      // Ignorar si está offline
    }
  }

  private convertWeight(val: number, fromUnit: 'lb' | 'kg', toUnit: 'lb' | 'kg'): number {
    if (!Number.isFinite(val)) return 0;
    if (fromUnit === toUnit) return Math.round(val * 10) / 10;
    const converted = fromUnit === 'kg' ? val * 2.20462 : val / 2.20462;
    return Math.round(converted * 10) / 10;
  }

  private findLatestSetsInLocalLogs(
    exerciseApiId?: string | null,
    exerciseName?: string | null
  ): ExerciseHistorySet[] | null {
    const cleanApiId = (exerciseApiId || '').trim();
    const cleanName = (exerciseName || '').trim().toLowerCase();
    const logs = this.workoutService.workoutLogs();
    if (!logs.length || (!cleanApiId && !cleanName)) return null;

    for (const log of logs) {
      if (!log.exercises?.length) continue;
      const matched = log.exercises.find((ex) => {
        if (cleanApiId && ex.exercise_api_id && String(ex.exercise_api_id).trim() === cleanApiId) return true;
        if (cleanName && (ex.exercise_name || '').trim().toLowerCase() === cleanName) return true;
        return false;
      });
      if (matched?.sets?.length) {
        return matched.sets
          .map((s) => ({
            set_number: Number(s.set_number || 1),
            set_type: (s.set_type || 'WORKING') as WorkoutSetType,
            reps_completed: Number(s.reps_completed || 0),
            weight_used: Number(s.weight_used || 0),
            weight_unit: (s.weight_unit === 'kg' ? 'kg' : 'lb') as 'lb' | 'kg',
            is_completed: s.is_completed !== false,
            rpe: s.rpe ?? null,
            duration_seconds: (s as any).duration_seconds ?? null,
            metrics: (s as any).metrics || {},
          }))
          .sort((a, b) => a.set_number - b.set_number);
      }
    }
    return null;
  }

  private applyPreviousSetsToExercise(
    ex: ActiveSessionExercise,
    prevSets: ExerciseHistorySet[]
  ): ActiveSessionExercise {
    if (!prevSets.length) return ex;
    const targetUnit = this.volumeUnit();
    const sets = ex.sets.map((s) => {
      const prev = prevSets.find((p) => p.set_number === s.set_number);
      if (!prev) return s;
      const prevWeight = this.convertWeight(Number(prev.weight_used || 0), prev.weight_unit || 'lb', targetUnit);
      const prevReps = prev.reps_completed > 0 ? Number(prev.reps_completed) : null;
      const prevDuration = prev.duration_seconds != null ? Number(prev.duration_seconds) : null;
      return {
        ...s,
        prev_weight: prevWeight,
        prev_reps: prevReps,
        prev_weight_unit: targetUnit,
        prev_duration_seconds: prevDuration,
      };
    });
    return { ...ex, sets };
  }

  private attachLocalPreviousToExercise(ex: ActiveSessionExercise): ActiveSessionExercise {
    const localPrev = this.findLatestSetsInLocalLogs(ex.exercise_api_id, ex.exercise_name);
    return localPrev ? this.applyPreviousSetsToExercise(ex, localPrev) : ex;
  }

  public async hydrateMissingExerciseDetails(
    exercises?: ActiveSessionExercise[]
  ): Promise<void> {
    const list = exercises || this.sessionExercises();
    if (!list.length) return;

    const apiIds = Array.from(
      new Set(
        list
          .filter(
            (ex) =>
              !ex.is_custom &&
              !!ex.exercise_api_id &&
              (!ex.image_url || !ex.gif_url || !ex.instruction_steps || ex.instruction_steps.length === 0)
          )
          .map((ex) => String(ex.exercise_api_id).trim())
          .filter(Boolean)
      )
    );

    if (!apiIds.length) return;

    const detailMap = new Map<string, any>();
    await Promise.all(
      apiIds.map(async (id) => {
        try {
          const res = await firstValueFrom(this.exerciseApi.getExerciseDetail(id));
          if (res?.data) {
            detailMap.set(id, res.data);
          }
        } catch {
          // Ignorar fallo individual de red/offline
        }
      })
    );

    if (!detailMap.size) return;

    this.sessionExercises.update((current) =>
      current.map((ex) => {
        const id = ex.exercise_api_id ? String(ex.exercise_api_id).trim() : '';
        if (!id || !detailMap.has(id)) return ex;
        const d = detailMap.get(id);
        const nextImage = ex.image_url || (d.image ? this.exerciseApi.getMediaUrl(d.image) : undefined);
        const nextGif = ex.gif_url || (d.gif_url ? this.exerciseApi.getMediaUrl(d.gif_url) : undefined);
        const nextSteps =
          ex.instruction_steps && ex.instruction_steps.length > 0
            ? ex.instruction_steps
            : d.instruction_steps?.length
              ? d.instruction_steps
              : d.instruction
                ? [d.instruction]
                : [];
        const nextSecondary =
          ex.secondary_muscles && ex.secondary_muscles.length > 0
            ? ex.secondary_muscles
            : d.secondary_muscles || [];

        return {
          ...ex,
          exercise_name:
            ex.exercise_name && !ex.exercise_name.startsWith('Ejercicio ')
              ? ex.exercise_name
              : d.name || ex.exercise_name,
          target_muscle:
            ex.target_muscle && ex.target_muscle !== 'general'
              ? ex.target_muscle
              : d.target || ex.target_muscle,
          equipment: ex.equipment || d.equipment || 'body weight',
          secondary_muscles: nextSecondary,
          image_url: nextImage,
          gif_url: nextGif,
          instruction_steps: nextSteps,
        };
      })
    );
  }

  private async hydrateMissingExerciseHistory(
    athleteId: string,
    exercises: ActiveSessionExercise[]
  ): Promise<void> {
    if (!athleteId || !exercises.length) return;
    const missing = exercises.filter((ex) =>
      !ex.sets.some((s) => s.prev_weight != null || s.prev_reps != null || s.prev_duration_seconds != null)
    );
    if (!missing.length) return;

    const historyMap = await this.workoutService.getLatestExerciseSetsMap(
      athleteId,
      missing.map((ex) => ({
        exerciseApiId: ex.exercise_api_id,
        exerciseName: ex.exercise_name,
      }))
    );
    if (!historyMap.size) return;

    this.sessionExercises.update((list) =>
      list.map((ex) => {
        const apiKey = ex.exercise_api_id ? `api:${String(ex.exercise_api_id).trim()}` : '';
        const nameKey = `name:${String(ex.exercise_name || '').trim().toLowerCase()}`;
        const prevSets = (apiKey ? historyMap.get(apiKey) : undefined) || historyMap.get(nameKey);
        if (!prevSets?.length) return ex;
        return this.applyPreviousSetsToExercise(ex, prevSets);
      })
    );
  }
}
