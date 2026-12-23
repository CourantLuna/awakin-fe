import { Injectable, inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom, timeout } from 'rxjs';
import { supabaseClient } from '../../../core/services/supabase.service';
import { compressImage } from '../../../core/helpers/image-compressor.helper';
import { blobOrFileToDataUrl } from '../../../core/helpers/image-data-url.helper';
import { environment } from '../../../../environments/environment';
import { ExerciseApiService } from './exercise-api.service';
import {
  deletePendingWorkoutPhoto,
  getPendingWorkoutPhoto,
  putPendingWorkoutPhoto,
} from './exercise-offline-store';
import { ExerciseDetail } from '../models/exercises.models';
import {
  WorkoutPlan,
  WorkoutPlanRoutine,
  WorkoutRoutine,
  WorkoutRoutineExercise,
  WorkoutRoutineSet,
  WorkoutLog,
  ActiveSessionExercise,
  WorkoutSetType,
  resolveExerciseTrackingType
} from '../models/workout.models';

export interface SaveWorkoutLogInput {
  athleteId: string;
  planId?: string | null;
  routineId?: string | null;
  routineName: string;
  routineDescription?: string | null;
  workoutDate: Date;
  durationMinutes: number;
  location?: string | null;
  notes?: string | null;
  photoFile?: File | null;
  volumeUnit: 'lb' | 'kg';
  exercises: ActiveSessionExercise[];
}

export interface UpdateWorkoutLogInput {
  logId: string;
  athleteId: string;
  routineName: string;
  routineDescription?: string | null;
  workoutDate: Date | string;
  durationMinutes: number;
  location?: string | null;
  notes?: string | null;
  volumeUnit?: 'lb' | 'kg';
  exercises: Array<{
    exercise_api_id?: string | null;
    is_custom?: boolean;
    exercise_name: string;
    target_muscle?: string | null;
    secondary_muscles?: string[];
    equipment?: string | null;
    media_urls?: string[];
    rest_seconds?: number;
    notes?: string | null;
    sets: Array<{
      set_number: number;
      set_type: WorkoutSetType;
      reps_completed: number;
      weight_used: number;
      weight_unit: 'lb' | 'kg';
      is_completed: boolean;
      rpe?: number | null;
    }>;
  }>;
}

export interface CreateRoutineInput {
  athleteId: string;
  name: string;
  description?: string | null;
  bannerFile?: File | null;
  planId?: string | null;
  dayOfWeek?: number | null;
  exercises: Array<{
    exercise_api_id?: string | null;
    is_custom: boolean;
    exercise_name?: string | null;
    target_muscle?: string | null;
    secondary_muscles: string[];
    equipment?: string | null;
    rest_seconds: number;
    notes?: string | null;
    sets: Array<{
      set_number: number;
      set_type: WorkoutSetType;
      target_reps: string;
      target_weight?: number | null;
      weight_unit: 'lb' | 'kg';
    }>;
  }>;
}

export interface ExerciseHistorySet {
  set_number: number;
  set_type: WorkoutSetType;
  reps_completed: number;
  weight_used: number;
  weight_unit: 'lb' | 'kg';
  is_completed: boolean;
  rpe?: number | null;
  duration_seconds?: number | null;
  metrics?: Record<string, any>;
}

export interface ExerciseHistorySession {
  log_id: string;
  workout_date: string;
  routine_name: string;
  tracking_type?: string | null;
  notes?: string | null;
  sets: ExerciseHistorySet[];
}

@Injectable({ providedIn: 'root' })
export class WorkoutSupabaseService {
  private readonly http = inject(HttpClient);
  private readonly exerciseApi = inject(ExerciseApiService);
  private readonly supabase = supabaseClient;
  private readonly exerciseCache = new Map<string, ExerciseDetail>();
  private readonly inFlightExerciseRequests = new Map<string, Promise<ExerciseDetail | null>>();

  // Estado reactivo del módulo Workout
  public activePlan = signal<WorkoutPlan | null>(null);
  public allRoutines = signal<WorkoutRoutine[]>([]);
  public workoutLogs = signal<WorkoutLog[]>([]);
  public pendingWhatsappStoryLog = signal<WorkoutLog | null>(null);
  public pendingWhatsappStoryLocalPhoto = signal<string | null>(null);
  public recentSavedWorkoutForStory = signal<WorkoutLog | null>(null);
  public isLoading = signal<boolean>(false);
  public lastLoadedAthleteId = signal<string | null>(null);
  public pendingOfflineLogsCount = signal<number>(this.readPendingQueue().length);

  private isSyncingPending = false;
  private readonly PENDING_LOGS_KEY = 'awakin_pending_workout_logs';

  private getWorkoutCacheKey(athleteId: string): string {
    return `awakin_workout_cache_${athleteId}`;
  }

  private readPendingQueue(): any[] {
    if (typeof localStorage === 'undefined') return [];
    try {
      const raw = localStorage.getItem(this.PENDING_LOGS_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  private writePendingQueue(queue: any[]): void {
    if (typeof localStorage === 'undefined') return;
    try {
      localStorage.setItem(this.PENDING_LOGS_KEY, JSON.stringify(queue));
    } catch {
      // Ignorar cuota llena
    }
    this.pendingOfflineLogsCount.set(queue.length);
  }

  private hydrateFromCache(athleteId: string): boolean {
    if (typeof localStorage === 'undefined') return false;
    try {
      const raw = localStorage.getItem(this.getWorkoutCacheKey(athleteId));
      if (!raw) return false;
      const parsed = JSON.parse(raw);
      if (parsed.activePlan !== undefined) this.activePlan.set(parsed.activePlan);
      if (Array.isArray(parsed.allRoutines)) this.allRoutines.set(parsed.allRoutines);
      if (Array.isArray(parsed.workoutLogs)) this.workoutLogs.set(parsed.workoutLogs);
      return true;
    } catch {
      return false;
    }
  }

  private saveToCache(athleteId: string): void {
    if (typeof localStorage === 'undefined') return;
    try {
      localStorage.setItem(
        this.getWorkoutCacheKey(athleteId),
        JSON.stringify({
          activePlan: this.activePlan(),
          allRoutines: this.allRoutines(),
          workoutLogs: this.workoutLogs(),
          cachedAt: Date.now()
        })
      );
    } catch {
      // Ignorar si excede cuota
    }
  }

  private async prefetchRoutineMedia(routines: WorkoutRoutine[], plan: WorkoutPlan | null): Promise<void> {
    if (typeof window === 'undefined' || (typeof navigator !== 'undefined' && !navigator.onLine)) return;

    const urls = new Set<string>();
    if (plan?.banner_url) urls.add(plan.banner_url);
    for (const r of routines) {
      if (r.banner_url) urls.add(r.banner_url);
      for (const ex of r.exercises || []) {
        for (const m of ex.media_urls || []) {
          if (m && /^https?:\/\//i.test(m) && !/youtu(\.be|be\.com)/i.test(m)) urls.add(m);
        }
        if (ex.apiDetail?.image) {
          const imgUrl = this.exerciseApi.getMediaUrl(ex.apiDetail.image);
          if (imgUrl) urls.add(imgUrl);
        }
        if (ex.apiDetail?.gif_url) {
          const gifUrl = this.exerciseApi.getMediaUrl(ex.apiDetail.gif_url);
          if (gifUrl) urls.add(gifUrl);
        }
      }
    }

    const list = Array.from(urls);
    const batchSize = 4;
    for (let i = 0; i < list.length; i += batchSize) {
      if (typeof navigator !== 'undefined' && !navigator.onLine) break;
      const batch = list.slice(i, i + batchSize);
      await Promise.all(
        batch.map(
          (url) =>
            fetch(url, { mode: 'no-cors' }).catch(() => undefined)
        )
      );
    }
  }

  /**
   * Carga planes asignados, rutinas propias e historial de entrenamientos desde Supabase (con caché offline)
   */
  public async loadAthleteWorkoutData(athleteId: string, force = false): Promise<void> {
    if (!athleteId) return;
    if (!force && this.lastLoadedAthleteId() === athleteId && this.allRoutines().length > 0) {
      return;
    }

    // Hidratar inmediatamente desde caché local para disponibilidad instantánea y modo offline
    if (this.allRoutines().length === 0) {
      this.hydrateFromCache(athleteId);
    }

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      this.lastLoadedAthleteId.set(athleteId);
      return;
    }

    this.isLoading.set(true);
    try {
      // 1. Buscar planes asignados al atleta (incluyendo custom_schedule JSONB por atleta)
      const { data: planLinks, error: planLinkErr } = await this.supabase
        .from('workout_plan_athletes')
        .select('plan_id, custom_schedule')
        .eq('athlete_id', athleteId)
        .eq('is_active', true);

      if (planLinkErr) {
        console.warn('Error cargando planes del atleta:', planLinkErr.message);
      }

      const customScheduleByPlan = new Map<string, { day_of_week: number; routine_id: string; sort_order: number }[]>();
      for (const l of planLinks || []) {
        if (l?.plan_id && Array.isArray(l.custom_schedule)) {
          const valid = l.custom_schedule
            .filter((item: any) => {
              const d = Number(item?.day_of_week);
              return item?.day_of_week !== null && item?.day_of_week !== undefined && Number.isInteger(d) && d >= 0 && d <= 7 && item?.routine_id;
            })
            .map((item: any, idx: number) => ({
              day_of_week: Number(item.day_of_week),
              routine_id: String(item.routine_id),
              sort_order: Number.isFinite(Number(item?.sort_order)) ? Number(item.sort_order) : idx + 1,
            }));
          if (valid.length > 0) {
            customScheduleByPlan.set(l.plan_id, valid);
          }
        }
      }

      const planIds = (planLinks || []).map((l: any) => l.plan_id).filter(Boolean);
      let loadedPlan: WorkoutPlan | null = null;
      const planRoutinesMap = new Map<string, WorkoutRoutine>();

      if (planIds.length > 0) {
        const { data: plansData } = await this.supabase
          .from('workout_plans')
          .select(`
            *,
            workout_plan_routines (
              id,
              plan_id,
              routine_id,
              day_of_week,
              sort_order,
              workout_routines (
                *,
                workout_routine_exercises (
                  *,
                  workout_routine_sets (*)
                )
              )
            )
          `)
          .in('id', planIds)
          .eq('is_active', true)
          .order('created_at', { ascending: false })
          .limit(1);

        if (plansData && plansData.length > 0) {
          const rawPlan = plansData[0];
          const rawLinks: any[] = rawPlan.workout_plan_routines || [];
          const customSchedule = customScheduleByPlan.get(rawPlan.id);

          let parsedLinks: WorkoutPlanRoutine[] = [];

          if (customSchedule && customSchedule.length > 0) {
            // Resolver primero las rutinas ya cargadas en workout_plan_routines
            const rawRoutineById = new Map<string, any>();
            for (const link of rawLinks) {
              if (link?.workout_routines?.id) {
                rawRoutineById.set(link.workout_routines.id, link.workout_routines);
              }
            }

            // Cargar desde workout_routines cualquier rutina personalizada que no esté en la plantilla base
            const missingIds = Array.from(
              new Set(customSchedule.map((item) => item.routine_id).filter((id) => !rawRoutineById.has(id)))
            );
            if (missingIds.length > 0) {
              const { data: extraRoutines } = await this.supabase
                .from('workout_routines')
                .select(`
                  *,
                  workout_routine_exercises (
                    *,
                    workout_routine_sets (*)
                  )
                `)
                .in('id', missingIds);

              for (const r of extraRoutines || []) {
                if (r?.id) rawRoutineById.set(r.id, r);
              }
            }

            parsedLinks = customSchedule
              .map((item, idx) => {
                const rawRoutine = rawRoutineById.get(item.routine_id);
                const parsedRoutine = rawRoutine
                  ? this.normalizeRoutine(rawRoutine, item.day_of_week)
                  : undefined;
                if (parsedRoutine) {
                  planRoutinesMap.set(parsedRoutine.id, parsedRoutine);
                }
                return {
                  id: `custom-${rawPlan.id}-${item.day_of_week}-${item.sort_order}-${item.routine_id}`,
                  plan_id: rawPlan.id,
                  routine_id: item.routine_id,
                  day_of_week: item.day_of_week,
                  sort_order: item.sort_order ?? idx + 1,
                  routine: parsedRoutine,
                };
              })
              .sort((a, b) => a.day_of_week - b.day_of_week || a.sort_order - b.sort_order);
          } else {
            // Fallback a la distribución original del plan (workout_plan_routines)
            parsedLinks = rawLinks
              .map((link: any) => {
                const rawRoutine = link.workout_routines;
                const parsedRoutine = rawRoutine
                  ? this.normalizeRoutine(rawRoutine, link.day_of_week)
                  : undefined;
                if (parsedRoutine) {
                  planRoutinesMap.set(parsedRoutine.id, parsedRoutine);
                }
                return {
                  id: link.id,
                  plan_id: link.plan_id,
                  routine_id: link.routine_id,
                  day_of_week: link.day_of_week,
                  sort_order: link.sort_order ?? 1,
                  routine: parsedRoutine
                };
              })
              .sort((a, b) => a.day_of_week - b.day_of_week || a.sort_order - b.sort_order);
          }

          loadedPlan = {
            id: rawPlan.id,
            name: rawPlan.name,
            description: rawPlan.description,
            banner_url: rawPlan.banner_url || null,
            start_date: rawPlan.start_date,
            end_date: rawPlan.end_date,
            created_by: rawPlan.created_by,
            kin_id: rawPlan.kin_id,
            is_active: rawPlan.is_active,
            plan_routines: parsedLinks
          };
        }
      }

      // 2. Cargar también rutinas creadas por el atleta que quizá no estén en el plan
      const { data: ownRoutinesData } = await this.supabase
        .from('workout_routines')
        .select(`
          *,
          workout_routine_exercises (
            *,
            workout_routine_sets (*)
          )
        `)
        .eq('created_by', athleteId)
        .eq('is_active', true)
        .order('created_at', { ascending: false });

      for (const rawR of ownRoutinesData || []) {
        if (!planRoutinesMap.has(rawR.id)) {
          planRoutinesMap.set(rawR.id, this.normalizeRoutine(rawR, null));
        }
      }

      const routinesList = Array.from(planRoutinesMap.values());

      // Calcular metadata derivada y publicar de inmediato sin bloquear la UI esperando el API de ejercicios
      routinesList.forEach((r) => this.computeRoutineDerivedMeta(r));
      this.activePlan.set(loadedPlan);
      this.allRoutines.set(routinesList);

      // 4. Cargar historial de entrenamientos (workout_logs) sin bloquear por enriquecimiento de medios
      await this.loadWorkoutLogs(athleteId, true);
      this.lastLoadedAthleteId.set(athleteId);
      this.saveToCache(athleteId);

      // 3b. Hidratar detalles/GIFs desde Exercise API en segundo plano (con timeout corto)
      void this.hydrateInBackground(athleteId, routinesList, loadedPlan);
    } catch (err) {
      console.error('Error cargando datos de entrenamiento:', err);
    } finally {
      this.isLoading.set(false);
    }
  }

  private async hydrateInBackground(
    athleteId: string,
    routinesList: WorkoutRoutine[],
    loadedPlan: WorkoutPlan | null
  ): Promise<void> {
    try {
      await this.hydrateRoutinesWithApiDetails(routinesList);
      routinesList.forEach((r) => this.computeRoutineDerivedMeta(r));
      this.allRoutines.set([...routinesList]);
      if (loadedPlan) {
        this.activePlan.set({ ...loadedPlan });
      }
      const logs = this.workoutLogs();
      if (logs.length > 0) {
        await this.enrichWorkoutLogsMedia(logs);
        this.workoutLogs.set([...logs]);
      }
      this.saveToCache(athleteId);
      void this.prefetchRoutineMedia(routinesList, loadedPlan);
      void this.exerciseApi.syncFullLibraryInBackground();
    } catch (err) {
      console.warn('Hidratación en segundo plano de Exercise API omitida:', err);
    }
  }

  public async loadWorkoutLogs(athleteId: string, skipMediaEnrich = false): Promise<void> {
    if (!athleteId) return;
    try {
      const { data, error } = await this.supabase
        .from('workout_logs')
        .select(`
          *,
          workout_log_exercises (
            *,
            workout_log_sets (*)
          )
        `)
        .eq('athlete_id', athleteId)
        .neq('is_active', false)
        .order('workout_date', { ascending: false })
        .limit(40);

      if (error) {
        console.warn('Error cargando workout_logs:', error.message);
        return;
      }

      const normalized: WorkoutLog[] = (data || []).map((log: any) => ({
        ...log,
        sets_by_muscle: log.sets_by_muscle || {},
        exercises: (log.workout_log_exercises || [])
          .map((ex: any) => ({
            ...ex,
            sets: (ex.workout_log_sets || []).sort((a: any, b: any) => a.set_number - b.set_number)
          }))
          .sort((a: any, b: any) => a.sort_order - b.sort_order)
      }));

      this.workoutLogs.set(normalized);
      if (!skipMediaEnrich) {
        await this.enrichWorkoutLogsMedia(normalized);
        this.workoutLogs.set([...normalized]);
      }
    } catch (e) {
      console.warn('Error en loadWorkoutLogs:', e);
    }
  }

  /**
   * Obtiene el historial completo de un ejercicio específico para el atleta logueado
   * (incluye sesiones más allá del límite de 40 logs en memoria, con fallback offline a workoutLogs).
   */
  public async getExerciseHistory(params: {
    athleteId: string;
    exerciseApiId?: string | null;
    exerciseName?: string | null;
  }): Promise<ExerciseHistorySession[]> {
    const { athleteId, exerciseApiId, exerciseName } = params;
    const cleanApiId = (exerciseApiId || '').trim();
    const cleanName = (exerciseName || '').trim();
    if (!athleteId || (!cleanApiId && !cleanName)) return [];

    const mapFromLocalLogs = (): ExerciseHistorySession[] => {
      const lowerName = cleanName.toLowerCase();
      const sessions: ExerciseHistorySession[] = [];
      for (const log of this.workoutLogs()) {
        if (!log.exercises?.length) continue;
        const matched = log.exercises.filter((ex) => {
          if (cleanApiId && ex.exercise_api_id && String(ex.exercise_api_id) === cleanApiId) return true;
          if (lowerName && (ex.exercise_name || '').trim().toLowerCase() === lowerName) return true;
          return false;
        });
        for (const ex of matched) {
          const sets = (ex.sets || [])
            .map((s) => ({
              set_number: s.set_number,
              set_type: s.set_type || 'WORKING',
              reps_completed: Number(s.reps_completed || 0),
              weight_used: Number(s.weight_used || 0),
              weight_unit: (s.weight_unit === 'kg' ? 'kg' : 'lb') as 'lb' | 'kg',
              is_completed: s.is_completed !== false,
              rpe: s.rpe ?? null,
              duration_seconds: (s as any).duration_seconds ?? null,
              metrics: (s as any).metrics || {},
            }))
            .sort((a, b) => a.set_number - b.set_number);
          if (sets.length === 0) continue;
          sessions.push({
            log_id: log.id,
            workout_date: log.workout_date,
            routine_name: log.routine_name || 'Entrenamiento',
            tracking_type: (ex as any).tracking_type || null,
            notes: ex.notes || null,
            sets,
          });
        }
      }
      return sessions.sort((a, b) => new Date(b.workout_date).getTime() - new Date(a.workout_date).getTime());
    };

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      return mapFromLocalLogs();
    }

    const runQuery = async (byApiId: boolean): Promise<any[]> => {
      let q = this.supabase
        .from('workout_log_exercises')
        .select(`
          id,
          log_id,
          exercise_api_id,
          exercise_name,
          tracking_type,
          notes,
          workout_logs!inner (
            id,
            athlete_id,
            workout_date,
            routine_name,
            is_active
          ),
          workout_log_sets (*)
        `)
        .eq('workout_logs.athlete_id', athleteId)
        .neq('workout_logs.is_active', false)
        .limit(120);

      if (byApiId && cleanApiId) {
        q = q.eq('exercise_api_id', cleanApiId);
      } else {
        q = q.ilike('exercise_name', cleanName);
      }

      const { data, error } = await q;
      if (error) {
        // Fallback sin columna tracking_type si no existe en BD antigua
        if (error.message?.includes('tracking_type')) {
          let fq = this.supabase
            .from('workout_log_exercises')
            .select(`
              id,
              log_id,
              exercise_api_id,
              exercise_name,
              notes,
              workout_logs!inner (
                id,
                athlete_id,
                workout_date,
                routine_name,
                is_active
              ),
              workout_log_sets (*)
            `)
            .eq('workout_logs.athlete_id', athleteId)
            .neq('workout_logs.is_active', false)
            .limit(120);
          fq = byApiId && cleanApiId ? fq.eq('exercise_api_id', cleanApiId) : fq.ilike('exercise_name', cleanName);
          const retry = await fq;
          return retry.data || [];
        }
        throw error;
      }
      return data || [];
    };

    try {
      let rows = cleanApiId ? await runQuery(true) : [];
      if (rows.length === 0 && cleanName) {
        rows = await runQuery(false);
      }

      const sessions: ExerciseHistorySession[] = rows
        .map((row: any) => {
          const log = Array.isArray(row.workout_logs) ? row.workout_logs[0] : row.workout_logs;
          const sets: ExerciseHistorySet[] = (row.workout_log_sets || [])
            .map((s: any) => ({
              set_number: Number(s.set_number || 1),
              set_type: (s.set_type || 'WORKING') as WorkoutSetType,
              reps_completed: Number(s.reps_completed || 0),
              weight_used: Number(s.weight_used || 0),
              weight_unit: (s.weight_unit === 'kg' ? 'kg' : 'lb') as 'lb' | 'kg',
              is_completed: s.is_completed !== false,
              rpe: s.rpe ?? null,
              duration_seconds: s.duration_seconds ?? null,
              metrics: s.metrics && typeof s.metrics === 'object' ? s.metrics : {},
            }))
            .sort((a: ExerciseHistorySet, b: ExerciseHistorySet) => a.set_number - b.set_number);

          return {
            log_id: log?.id || row.log_id,
            workout_date: log?.workout_date || '',
            routine_name: log?.routine_name || 'Entrenamiento',
            tracking_type: row.tracking_type || null,
            notes: row.notes || null,
            sets,
          };
        })
        .filter((s) => !!s.workout_date && s.sets.length > 0)
        .sort((a, b) => new Date(b.workout_date).getTime() - new Date(a.workout_date).getTime());

      return sessions;
    } catch (err) {
      console.warn('Error consultando historial de ejercicio, usando caché local:', err);
      return mapFromLocalLogs();
    }
  }

  /**
   * Obtiene en lote las series del último entrenamiento registrado para cada ejercicio indicado
   * (priorizando caché local `workoutLogs` y consultando Supabase para los faltantes).
   */
  public async getLatestExerciseSetsMap(
    athleteId: string,
    items: Array<{ exerciseApiId?: string | null; exerciseName: string }>
  ): Promise<Map<string, ExerciseHistorySet[]>> {
    const result = new Map<string, ExerciseHistorySet[]>();
    if (!athleteId || !items.length) return result;

    const apiIds = Array.from(
      new Set(items.map((i) => (i.exerciseApiId || '').trim()).filter(Boolean))
    );
    const names = Array.from(
      new Set(items.map((i) => (i.exerciseName || '').trim().toLowerCase()).filter(Boolean))
    );

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      return result;
    }

    try {
      const queries: Promise<any[]>[] = [];

      if (apiIds.length > 0) {
        queries.push(
          (async () => {
            const { data } = await this.supabase
              .from('workout_log_exercises')
              .select(`
                exercise_api_id,
                exercise_name,
                workout_logs!inner ( athlete_id, workout_date, is_active ),
                workout_log_sets (*)
              `)
              .eq('workout_logs.athlete_id', athleteId)
              .neq('workout_logs.is_active', false)
              .in('exercise_api_id', apiIds)
              .limit(200);
            return data || [];
          })()
        );
      }

      if (names.length > 0) {
        // Fallback por nombre para ejercicios custom o sin exercise_api_id
        queries.push(
          (async () => {
            const { data } = await this.supabase
              .from('workout_log_exercises')
              .select(`
                exercise_api_id,
                exercise_name,
                workout_logs!inner ( athlete_id, workout_date, is_active ),
                workout_log_sets (*)
              `)
              .eq('workout_logs.athlete_id', athleteId)
              .neq('workout_logs.is_active', false)
              .limit(200);
            return (data || []).filter((r: any) =>
              names.includes(String(r.exercise_name || '').trim().toLowerCase())
            );
          })()
        );
      }

      const batches = await Promise.all(queries);
      const allRows = batches.flat();

      // Ordenar del más reciente al más antiguo
      allRows.sort((a: any, b: any) => {
        const logA = Array.isArray(a.workout_logs) ? a.workout_logs[0] : a.workout_logs;
        const logB = Array.isArray(b.workout_logs) ? b.workout_logs[0] : b.workout_logs;
        return new Date(logB?.workout_date || 0).getTime() - new Date(logA?.workout_date || 0).getTime();
      });

      for (const row of allRows) {
        const rawSets = (row.workout_log_sets || []) as any[];
        if (!rawSets.length) continue;

        const mappedSets: ExerciseHistorySet[] = rawSets
          .map((s: any) => ({
            set_number: Number(s.set_number || 1),
            set_type: (s.set_type || 'WORKING') as WorkoutSetType,
            reps_completed: Number(s.reps_completed || 0),
            weight_used: Number(s.weight_used || 0),
            weight_unit: (s.weight_unit === 'kg' ? 'kg' : 'lb') as 'lb' | 'kg',
            is_completed: s.is_completed !== false,
            rpe: s.rpe ?? null,
            duration_seconds: s.duration_seconds ?? null,
            metrics: s.metrics && typeof s.metrics === 'object' ? s.metrics : {},
          }))
          .sort((a, b) => a.set_number - b.set_number);

        const apiKey = row.exercise_api_id ? `api:${String(row.exercise_api_id).trim()}` : null;
        const nameKey = row.exercise_name ? `name:${String(row.exercise_name).trim().toLowerCase()}` : null;

        if (apiKey && !result.has(apiKey)) {
          result.set(apiKey, mappedSets);
        }
        if (nameKey && !result.has(nameKey)) {
          result.set(nameKey, mappedSets);
        }
      }
    } catch (err) {
      console.warn('Error cargando historial reciente en lote:', err);
    }

    return result;
  }

  /**
   * Guarda una sesión completada en workout_logs + workout_log_exercises + workout_log_sets
   */
  public async saveWorkoutLog(input: SaveWorkoutLogInput): Promise<WorkoutLog> {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      return this.queueOfflineWorkoutLog(input);
    }

    try {
      return await this.saveWorkoutLogOnline(input);
    } catch (err: any) {
      const msg = String(err?.message || err || '').toLowerCase();
      if (
        (typeof navigator !== 'undefined' && !navigator.onLine) ||
        msg.includes('failed to fetch') ||
        msg.includes('network')
      ) {
        return this.queueOfflineWorkoutLog(input);
      }
      throw err;
    }
  }

  private async queueOfflineWorkoutLog(input: SaveWorkoutLogInput): Promise<WorkoutLog> {
    const queue = this.readPendingQueue();
    const { photoFile, ...serializable } = input;
    const tempId = `offline_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

    let hasPendingPhoto = false;
    if (photoFile) {
      await putPendingWorkoutPhoto(tempId, photoFile);
      hasPendingPhoto = true;
    }

    queue.push({
      ...serializable,
      workoutDate: input.workoutDate.toISOString(),
      tempId,
      hasPendingPhoto,
    });
    this.writePendingQueue(queue);

    const optimisticLog: WorkoutLog = {
      id: tempId,
      athlete_id: input.athleteId,
      plan_id: input.planId || null,
      routine_id: input.routineId || null,
      routine_name: input.routineName,
      routine_description: input.routineDescription || null,
      workout_date: input.workoutDate.toISOString(),
      duration_minutes: Math.max(1, Math.round(input.durationMinutes)),
      location: input.location?.trim() || null,
      photo_url: null,
      total_volume: 0,
      volume_unit: input.volumeUnit,
      total_sets: input.exercises.reduce(
        (acc, ex) => acc + ex.sets.filter((s) => s.is_completed).length,
        0
      ),
      sets_by_muscle: {},
      notes: input.notes?.trim() || null,
      is_active: true,
    };

    this.workoutLogs.update((prev) => [optimisticLog, ...prev]);
    this.saveToCache(input.athleteId);
    return optimisticLog;
  }

  public async syncPendingWorkoutLogs(): Promise<void> {
    if (this.isSyncingPending) return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) return;

    const queue = this.readPendingQueue();
    if (queue.length === 0) return;

    this.isSyncingPending = true;
    try {
      const remaining: any[] = [];
      let syncedAthleteId: string | null = null;

      for (const item of queue) {
        try {
          const pendingPhoto = item.tempId ? await getPendingWorkoutPhoto(item.tempId) : null;
          await this.saveWorkoutLogOnline({
            ...item,
            workoutDate: new Date(item.workoutDate),
            photoFile: pendingPhoto,
          });
          if (item.tempId) {
            await deletePendingWorkoutPhoto(item.tempId);
          }
          syncedAthleteId = item.athleteId || syncedAthleteId;
        } catch {
          remaining.push(item);
        }
      }

      this.writePendingQueue(remaining);
      if (syncedAthleteId) {
        await this.loadWorkoutLogs(syncedAthleteId);
        this.saveToCache(syncedAthleteId);
      }
    } finally {
      this.isSyncingPending = false;
    }
  }

  private async saveWorkoutLogOnline(input: SaveWorkoutLogInput): Promise<WorkoutLog> {
    let photoUrl: string | null = null;
    let localPhotoDataUrl: string | null = null;
    if (input.photoFile) {
      const [uploadedUrl, compressedLocal] = await Promise.all([
        this.uploadWorkoutPhoto(input.photoFile, input.athleteId),
        compressImage(input.photoFile, 1080, 0.85)
          .then((blob) => blobOrFileToDataUrl(blob))
          .catch(() => null),
      ]);
      photoUrl = uploadedUrl;
      localPhotoDataUrl = compressedLocal;
    }

    let totalVolume = 0;
    let totalSets = 0;
    const setsByMuscle: Record<string, number> = {};

    for (const ex of input.exercises) {
      const completedSets = ex.sets.filter((s) => s.is_completed);
      if (completedSets.length === 0) continue;

      totalSets += completedSets.length;
      const muscleKey = (ex.target_muscle || 'general').toLowerCase().trim();
      setsByMuscle[muscleKey] = (setsByMuscle[muscleKey] || 0) + completedSets.length;

      const mode = (ex as any).tracking_type || 'WEIGHT_REPS';
      if (mode === 'WEIGHT_REPS') {
        for (const s of completedSets) {
          const w = Number(s.weight_used || 0);
          const r = Number(s.reps_completed || 0);
          // Convertir a volumeUnit si difiere
          const weightInUnit =
            s.weight_unit === input.volumeUnit
              ? w
              : input.volumeUnit === 'kg'
                ? w * 0.453592
                : w * 2.20462;
          totalVolume += weightInUnit * r;
        }
      }
    }

    const { data: logRow, error: logErr } = await this.supabase
      .from('workout_logs')
      .insert({
        athlete_id: input.athleteId,
        plan_id: input.planId || null,
        routine_id: input.routineId || null,
        routine_name: input.routineName,
        routine_description: input.routineDescription || null,
        workout_date: input.workoutDate.toISOString(),
        duration_minutes: Math.max(1, Math.round(input.durationMinutes)),
        location: input.location?.trim() || null,
        photo_url: photoUrl,
        total_volume: Math.round(totalVolume * 100) / 100,
        volume_unit: input.volumeUnit,
        total_sets: totalSets,
        sets_by_muscle: setsByMuscle,
        notes: input.notes?.trim() || null
      })
      .select()
      .single();

    if (logErr || !logRow) {
      throw new Error(logErr?.message || 'No se pudo guardar el registro de entrenamiento.');
    }

    // Insertar ejercicios y series ejecutadas
    for (let idx = 0; idx < input.exercises.length; idx++) {
      const ex = input.exercises[idx];
      const exInsertBase: any = {
        log_id: logRow.id,
        exercise_api_id: ex.is_custom ? null : ex.exercise_api_id || null,
        is_custom: ex.is_custom,
        exercise_name: ex.exercise_name,
        target_muscle: ex.target_muscle || null,
        secondary_muscles: ex.secondary_muscles || [],
        equipment: ex.equipment || null,
        tracking_type: (ex as any).tracking_type || 'WEIGHT_REPS',
        media_urls: ex.media_urls || [],
        rest_seconds: ex.rest_seconds,
        notes: ex.notes || null,
        sort_order: idx + 1
      };

      let { data: exRow, error: exErr } = await this.supabase
        .from('workout_log_exercises')
        .insert(exInsertBase)
        .select()
        .single();

      if (exErr && exErr.message?.includes('tracking_type')) {
        const { tracking_type: _t, ...fallbackEx } = exInsertBase;
        const retry = await this.supabase.from('workout_log_exercises').insert(fallbackEx).select().single();
        exRow = retry.data;
        exErr = retry.error;
      }

      if (exErr || !exRow) continue;

      if (ex.sets.length > 0) {
        const setsPayload = ex.sets.map((s) => ({
          log_exercise_id: exRow.id,
          set_number: s.set_number,
          set_type: s.set_type,
          reps_completed: Math.max(0, Math.round(Number(s.reps_completed || 0))),
          weight_used: Math.max(0, Number(s.weight_used || 0)),
          weight_unit: s.weight_unit,
          is_completed: s.is_completed,
          duration_seconds: (s as any).duration_seconds != null ? Math.max(0, Math.round(Number((s as any).duration_seconds))) : null,
          metrics: (s as any).metrics && typeof (s as any).metrics === 'object' ? (s as any).metrics : {}
        }));

        const { error: setErr } = await this.supabase.from('workout_log_sets').insert(setsPayload);
        if (setErr && (setErr.message?.includes('duration_seconds') || setErr.message?.includes('metrics'))) {
          const fallbackSets = setsPayload.map(({ duration_seconds: _d, metrics: _m, ...rest }) => rest);
          await this.supabase.from('workout_log_sets').insert(fallbackSets);
        }
      }
    }

    await this.loadWorkoutLogs(input.athleteId);
    this.saveToCache(input.athleteId);
    const createdLog = this.workoutLogs().find((l) => l.id === logRow.id);
    const finalLog = createdLog || (logRow as WorkoutLog);
    this.pendingWhatsappStoryLocalPhoto.set(localPhotoDataUrl);
    this.pendingWhatsappStoryLog.set(finalLog);
    this.recentSavedWorkoutForStory.set(finalLog);
    return finalLog;
  }

  /**
   * Deshabilita (soft-delete) una sesión de entrenamiento marcando is_active = false
   */
  public async deleteWorkoutLog(logId: string, athleteId: string): Promise<void> {
    if (!logId || !athleteId) return;
    const { error } = await this.supabase
      .from('workout_logs')
      .update({ is_active: false })
      .eq('id', logId)
      .eq('athlete_id', athleteId);

    if (error) {
      throw new Error(error.message || 'No se pudo eliminar el entrenamiento');
    }

    this.workoutLogs.update((list) => list.filter((l) => l.id !== logId));
  }

  /**
   * Actualiza un entrenamiento existente en workout_logs + workout_log_exercises + workout_log_sets
   * Conserva intacta la imagen/banner original del coach y el nombre de la rutina si viene fijado
   */
  public async updateWorkoutLog(input: UpdateWorkoutLogInput): Promise<WorkoutLog> {
    const volUnit = input.volumeUnit || 'lb';
    let totalVolume = 0;
    let totalSets = 0;
    const setsByMuscle: Record<string, number> = {};

    for (const ex of input.exercises) {
      const completedSets = (ex.sets || []).filter((s) => s.is_completed !== false);
      if (completedSets.length === 0) continue;

      totalSets += completedSets.length;
      const muscleKey = (ex.target_muscle || 'general').toLowerCase().trim();
      setsByMuscle[muscleKey] = (setsByMuscle[muscleKey] || 0) + completedSets.length;

      const exMode = resolveExerciseTrackingType(ex as any);
      if (exMode === 'WEIGHT_REPS') {
        for (const s of completedSets) {
          const w = Number(s.weight_used || 0);
          const r = Number(s.reps_completed || 0);
          const weightInUnit =
            s.weight_unit === volUnit
              ? w
              : volUnit === 'kg'
                ? w * 0.453592
                : w * 2.20462;
          totalVolume += weightInUnit * r;
        }
      }
    }

    const isoDate = typeof input.workoutDate === 'string'
      ? (input.workoutDate.includes('T') ? input.workoutDate : new Date(input.workoutDate + 'T12:00:00Z').toISOString())
      : input.workoutDate.toISOString();

    const { data: logRow, error: logErr } = await this.supabase
      .from('workout_logs')
      .update({
        routine_name: input.routineName,
        routine_description: input.routineDescription || null,
        workout_date: isoDate,
        duration_minutes: Math.max(1, Math.round(input.durationMinutes)),
        location: input.location?.trim() || null,
        total_volume: Math.round(totalVolume * 100) / 100,
        volume_unit: volUnit,
        total_sets: totalSets,
        sets_by_muscle: setsByMuscle,
        notes: input.notes?.trim() || null
      })
      .eq('id', input.logId)
      .select()
      .single();

    if (logErr || !logRow) {
      throw new Error(logErr?.message || 'No se pudo actualizar el registro de entrenamiento.');
    }

    // Limpiar ejercicios y series previos de este log para reemplazarlos limpiamente
    const { data: existingExs } = await this.supabase
      .from('workout_log_exercises')
      .select('id')
      .eq('log_id', input.logId);

    if (existingExs && existingExs.length > 0) {
      const exIds = existingExs.map((e: any) => e.id);
      await this.supabase.from('workout_log_sets').delete().in('log_exercise_id', exIds);
      await this.supabase.from('workout_log_exercises').delete().eq('log_id', input.logId);
    }

    // Insertar ejercicios y series actualizados
    for (let idx = 0; idx < input.exercises.length; idx++) {
      const ex = input.exercises[idx];
      const exTrackingType = resolveExerciseTrackingType(ex as any);
      const exPayload: Record<string, any> = {
        log_id: input.logId,
        exercise_api_id: ex.exercise_api_id || null,
        is_custom: ex.is_custom ?? true,
        exercise_name: ex.exercise_name,
        target_muscle: ex.target_muscle || null,
        secondary_muscles: ex.secondary_muscles || [],
        equipment: ex.equipment || null,
        tracking_type: exTrackingType,
        media_urls: ex.media_urls || [],
        rest_seconds: ex.rest_seconds || 90,
        notes: ex.notes || null,
        sort_order: idx + 1
      };
      let { data: exRow, error: exErr } = await this.supabase
        .from('workout_log_exercises')
        .insert(exPayload)
        .select()
        .single();

      if (exErr && exErr.message?.includes('tracking_type')) {
        delete exPayload['tracking_type'];
        const retry = await this.supabase
          .from('workout_log_exercises')
          .insert(exPayload)
          .select()
          .single();
        exRow = retry.data;
        exErr = retry.error;
      }

      if (exErr || !exRow) {
        console.error('Error insertando workout_log_exercise:', exErr);
        continue;
      }

      if (ex.sets && ex.sets.length > 0) {
        const setsPayload = ex.sets.map((s: any, sIdx: number) => ({
          log_exercise_id: exRow.id,
          set_number: s.set_number || sIdx + 1,
          set_type: s.set_type || 'WORKING',
          reps_completed: exTrackingType === 'WEIGHT_REPS' ? Math.max(0, Math.round(Number(s.reps_completed || 0))) : 0,
          weight_used: exTrackingType === 'WEIGHT_REPS' ? Math.max(0, Number(s.weight_used || 0)) : 0,
          weight_unit: s.weight_unit || volUnit,
          is_completed: s.is_completed !== false,
          rpe: s.rpe || null,
          duration_seconds: s.duration_seconds != null ? Math.max(0, Math.round(Number(s.duration_seconds))) : null,
          metrics: exTrackingType === 'WEIGHT_REPS' || exTrackingType === 'DURATION' ? {} : (s.metrics || {})
        }));

        let { error: setsErr } = await this.supabase.from('workout_log_sets').insert(setsPayload);
        if (setsErr && (setsErr.message?.includes('duration_seconds') || setsErr.message?.includes('metrics'))) {
          const fallbackSets = setsPayload.map(({ duration_seconds, metrics, ...rest }) => rest);
          const retrySets = await this.supabase.from('workout_log_sets').insert(fallbackSets);
          setsErr = retrySets.error;
        }
        if (setsErr) {
          console.error('Error insertando workout_log_sets:', setsErr);
        }
      }
    }

    // Recargar la lista global de workout logs del atleta
    await this.loadWorkoutLogs(input.athleteId);

    // Obtener y devolver el registro completo con workout_log_exercises y workout_log_sets
    const { data: fullLogRow, error: fetchErr } = await this.supabase
      .from('workout_logs')
      .select(`
        *,
        workout_log_exercises (
          *,
          workout_log_sets (*)
        )
      `)
      .eq('id', input.logId)
      .single();

    if (!fetchErr && fullLogRow) {
      const normalizedLog: WorkoutLog = {
        ...fullLogRow,
        sets_by_muscle: fullLogRow.sets_by_muscle || {},
        exercises: (fullLogRow.workout_log_exercises || [])
          .map((e: any) => ({
            ...e,
            sets: (e.workout_log_sets || []).sort((a: any, b: any) => a.set_number - b.set_number)
          }))
          .sort((a: any, b: any) => a.sort_order - b.sort_order)
      };

      await this.enrichWorkoutLogsMedia([normalizedLog]);

      // Sincronizar en el signal workoutLogs
      this.workoutLogs.update((logs) =>
        logs.map((l) => (l.id === normalizedLog.id ? normalizedLog : l))
      );

      return normalizedLog;
    }

    const reloaded = this.workoutLogs().find((l) => l.id === input.logId);
    return reloaded || (logRow as WorkoutLog);
  }

  /**
   * Crea una nueva rutina en Supabase (soporta ejercicios del API y ejercicios personalizados)
   */
  public async createRoutine(input: CreateRoutineInput): Promise<WorkoutRoutine> {
    let bannerUrl: string | null = null;
    if (input.bannerFile) {
      bannerUrl = await this.uploadRoutineBanner(input.bannerFile, input.athleteId);
    }

    const { data: routineRow, error: rErr } = await this.supabase
      .from('workout_routines')
      .insert({
        name: input.name.trim(),
        description: input.description?.trim() || null,
        banner_url: bannerUrl,
        created_by: input.athleteId,
        is_active: true
      })
      .select()
      .single();

    if (rErr || !routineRow) {
      throw new Error(rErr?.message || 'No se pudo crear la rutina.');
    }

    for (let i = 0; i < input.exercises.length; i++) {
      const ex = input.exercises[i];
      const { data: exRow, error: exErr } = await this.supabase
        .from('workout_routine_exercises')
        .insert({
          routine_id: routineRow.id,
          exercise_api_id: ex.is_custom ? null : ex.exercise_api_id || null,
          is_custom: ex.is_custom,
          exercise_name: ex.is_custom ? ex.exercise_name : null,
          target_muscle: ex.is_custom ? ex.target_muscle : null,
          secondary_muscles: ex.is_custom ? ex.secondary_muscles : [],
          equipment: ex.is_custom ? ex.equipment : null,
          rest_seconds: ex.rest_seconds,
          notes: ex.notes || null,
          sort_order: i + 1
        })
        .select()
        .single();

      if (exErr || !exRow) continue;

      if (ex.sets.length > 0) {
        await this.supabase.from('workout_routine_sets').insert(
          ex.sets.map((s) => ({
            routine_exercise_id: exRow.id,
            set_number: s.set_number,
            set_type: s.set_type,
            target_reps: s.target_reps,
            target_weight: s.target_weight ?? null,
            weight_unit: s.weight_unit
          }))
        );
      }
    }

    if (input.planId && input.dayOfWeek) {
      await this.supabase.from('workout_plan_routines').insert({
        plan_id: input.planId,
        routine_id: routineRow.id,
        day_of_week: input.dayOfWeek,
        sort_order: 1
      });
    }

    await this.loadAthleteWorkoutData(input.athleteId, true);
    const created = this.allRoutines().find((r) => r.id === routineRow.id);
    return created || this.normalizeRoutine(routineRow, input.dayOfWeek ?? null);
  }

  /**
   * Sube un banner a 'routine_banners' y actualiza workout_routines.banner_url en Supabase y en los signals locales
   */
  public async updateRoutineBanner(routineId: string, file: File): Promise<string> {
    const publicUrl = await this.uploadRoutineBanner(file, routineId);
    const { error } = await this.supabase
      .from('workout_routines')
      .update({ banner_url: publicUrl })
      .eq('id', routineId);

    if (error) {
      throw new Error(error.message || 'No se pudo actualizar el banner de la rutina.');
    }

    this.allRoutines.update((list) =>
      list.map((r) => (r.id === routineId ? { ...r, banner_url: publicUrl } : r))
    );

    this.activePlan.update((plan) => {
      if (!plan) return plan;
      return {
        ...plan,
        plan_routines: plan.plan_routines.map((pr) =>
          pr.routine?.id === routineId
            ? { ...pr, routine: { ...pr.routine, banner_url: publicUrl } }
            : pr
        )
      };
    });

    return publicUrl;
  }

  /**
   * Obtiene el detalle de un ejercicio del API usando caché en memoria
   */
  public async getCachedExerciseDetail(apiId: string): Promise<ExerciseDetail | null> {
    if (!apiId) return null;
    if (this.exerciseCache.has(apiId)) {
      return this.exerciseCache.get(apiId)!;
    }
    if (this.inFlightExerciseRequests.has(apiId)) {
      return this.inFlightExerciseRequests.get(apiId)!;
    }

    const reqPromise = (async (): Promise<ExerciseDetail | null> => {
      try {
        const res = await firstValueFrom(
          this.exerciseApi.getExerciseDetail(apiId).pipe(timeout(4500))
        );
        if (res?.data) {
          this.exerciseCache.set(apiId, res.data);
          return res.data;
        }
      } catch (e) {
        console.warn(`No se pudo cargar ejercicio ${apiId} del API:`, e);
      } finally {
        this.inFlightExerciseRequests.delete(apiId);
      }
      return null;
    })();

    this.inFlightExerciseRequests.set(apiId, reqPromise);
    return reqPromise;
  }

  private normalizeRoutine(raw: any, dayOfWeek: number | null): WorkoutRoutine {
    const exercises: WorkoutRoutineExercise[] = (raw.workout_routine_exercises || [])
      .map((ex: any) => ({
        ...ex,
        secondary_muscles: ex.secondary_muscles || [],
        media_urls: ex.media_urls || [],
        sets: ((ex.workout_routine_sets || []) as WorkoutRoutineSet[]).sort(
          (a, b) => a.set_number - b.set_number
        )
      }))
      .sort((a: WorkoutRoutineExercise, b: WorkoutRoutineExercise) => a.sort_order - b.sort_order);

    const routine: WorkoutRoutine = {
      id: raw.id,
      name: raw.name,
      description: raw.description,
      banner_url: raw.banner_url || null,
      created_by: raw.created_by,
      kin_id: raw.kin_id,
      is_active: raw.is_active,
      exercises,
      day_of_week: dayOfWeek
    };
    this.computeRoutineDerivedMeta(routine);
    return routine;
  }

  public async ensurePlanHydratedForExport(plan: WorkoutPlan): Promise<WorkoutPlan> {
    const routinesToHydrate: WorkoutRoutine[] = [];
    for (const pr of plan.plan_routines || []) {
      const r = pr.routine;
      if (!r?.exercises?.length) continue;
      const needsHydration = r.exercises.some(
        (ex) => !ex.is_custom && !!ex.exercise_api_id && !ex.apiDetail
      );
      if (needsHydration) {
        routinesToHydrate.push(r);
      }
    }
    if (routinesToHydrate.length > 0) {
      await this.hydrateRoutinesWithApiDetails(routinesToHydrate);
    }
    return plan;
  }

  private async hydrateRoutinesWithApiDetails(routines: WorkoutRoutine[]): Promise<void> {
    const apiIds = new Set<string>();
    for (const r of routines) {
      for (const ex of r.exercises) {
        if (!ex.is_custom && ex.exercise_api_id) {
          apiIds.add(ex.exercise_api_id);
        }
      }
    }

    await Promise.all(Array.from(apiIds).map((id) => this.getCachedExerciseDetail(id)));

    for (const r of routines) {
      for (const ex of r.exercises) {
        if (!ex.is_custom && ex.exercise_api_id) {
          const detail = this.exerciseCache.get(ex.exercise_api_id);
          if (detail) {
            ex.apiDetail = detail;
            ex.exercise_name = ex.exercise_name || detail.name;
            ex.target_muscle = ex.target_muscle || detail.target;
            if (!ex.secondary_muscles || ex.secondary_muscles.length === 0) {
              ex.secondary_muscles = detail.secondary_muscles || [];
            }
            ex.equipment = ex.equipment || detail.equipment;
          }
        }
      }
    }
  }

  public async enrichWorkoutLogsMedia(logs: WorkoutLog[]): Promise<void> {
    const apiIds = new Set<string>();
    for (const log of logs) {
      if (log.exercises) {
        for (const ex of log.exercises) {
          if (ex.exercise_api_id) {
            apiIds.add(ex.exercise_api_id);
          }
        }
      }
    }

    if (apiIds.size > 0) {
      await Promise.all(Array.from(apiIds).map((id) => this.getCachedExerciseDetail(id)));
    }

    const routines = this.allRoutines();

    for (const log of logs) {
      if (!log.exercises) continue;
      for (const ex of log.exercises) {
        let detail = ex.exercise_api_id ? this.exerciseCache.get(ex.exercise_api_id) : null;

        // Si no tiene detail por ID directo, buscar en rutinas cargadas por coincidencia de nombre
        if (!detail && ex.exercise_name) {
          const lowerName = ex.exercise_name.trim().toLowerCase();
          for (const r of routines) {
            const match = r.exercises.find(
              (re) =>
                re.exercise_name?.trim().toLowerCase() === lowerName ||
                re.apiDetail?.name?.trim().toLowerCase() === lowerName
            );
            if (match) {
              if (match.apiDetail) {
                detail = match.apiDetail;
              }
              if (!ex.exercise_api_id && match.exercise_api_id) {
                ex.exercise_api_id = match.exercise_api_id;
              }
              if (!ex.equipment && match.equipment) {
                ex.equipment = match.equipment;
              }
              if (!ex.target_muscle && match.target_muscle) {
                ex.target_muscle = match.target_muscle;
              }
              if ((!ex.secondary_muscles || ex.secondary_muscles.length === 0) && match.secondary_muscles?.length) {
                ex.secondary_muscles = match.secondary_muscles;
              }
              if (!ex.notes && match.notes) {
                ex.notes = match.notes;
              }
              if (!ex.rest_seconds && match.rest_seconds) {
                ex.rest_seconds = match.rest_seconds;
              }
              break;
            }
          }
        }

        if (detail) {
          ex.image_url = detail.image ? this.exerciseApi.getMediaUrl(detail.image) : undefined;
          ex.gif_url = detail.gif_url ? this.exerciseApi.getMediaUrl(detail.gif_url) : undefined;
          ex.instruction_steps = detail.instruction_steps || (detail.instruction ? [detail.instruction] : []);
          if (!ex.equipment) ex.equipment = detail.equipment;
          if (!ex.target_muscle) ex.target_muscle = detail.target;
          if (!ex.secondary_muscles || ex.secondary_muscles.length === 0) {
            ex.secondary_muscles = detail.secondary_muscles || [];
          }
        } else if (ex.media_urls && ex.media_urls.length > 0 && !ex.image_url) {
          ex.image_url = ex.media_urls[0];
        }
      }
    }
  }

  private computeRoutineDerivedMeta(routine: WorkoutRoutine): void {
    let totalSets = 0;
    let totalRestSeconds = 0;
    const muscles = new Set<string>();

    for (const ex of routine.exercises) {
      const setsCount = ex.sets?.length || 0;
      totalSets += setsCount;
      totalRestSeconds += setsCount * (ex.rest_seconds || 75) + setsCount * 40;
      if (ex.target_muscle) {
        muscles.add(ex.target_muscle);
      }
    }

    routine.total_sets = totalSets;
    routine.focus_muscles = Array.from(muscles).slice(0, 4);
    routine.estimated_minutes = Math.max(15, Math.round(totalRestSeconds / 60));
  }

  private async uploadWorkoutPhoto(file: File, athleteId: string): Promise<string> {
    const filename = `workout_${athleteId}_${Date.now()}_${Math.random().toString(36).substring(2, 7)}.jpg`;
    return this.uploadImageToBucket(file, 'workout_photos', `workouts/${athleteId}/${filename}`, filename, 1080);
  }

  private async uploadRoutineBanner(file: File, ownerKey: string): Promise<string> {
    const filename = `banner_${ownerKey}_${Date.now()}_${Math.random().toString(36).substring(2, 7)}.jpg`;
    return this.uploadImageToBucket(file, 'routine_banners', `routines/${ownerKey}/${filename}`, filename, 1400);
  }

  private async uploadImageToBucket(
    file: File,
    bucket: string,
    storagePath: string,
    filename: string,
    maxDimension: number
  ): Promise<string> {
    const compressed = await compressImage(file, maxDimension, 0.82);

    let backendDetail: string | null = null;
    try {
      const formData = new FormData();
      formData.append('file', compressed, filename);
      const res: any = await firstValueFrom(
        this.http.post(`${environment.apiUrl}/athletes/upload-media?bucket=${bucket}`, formData)
      );
      if (res?.public_url) {
        return res.public_url;
      }
    } catch (e: any) {
      console.warn(`Backend upload a ${bucket} falló, intentando Supabase directo:`, e);
      backendDetail = e?.error?.detail || e?.message || null;
    }

    const { error } = await this.supabase.storage
      .from(bucket)
      .upload(storagePath, compressed, {
        contentType: 'image/jpeg',
        upsert: true,
        cacheControl: '31536000'
      });

    if (error) {
      throw new Error(backendDetail || error.message || `No se pudo subir la imagen al bucket '${bucket}'.`);
    }

    const { data } = this.supabase.storage.from(bucket).getPublicUrl(storagePath);
    if (!data?.publicUrl) {
      throw new Error(`No se pudo obtener la URL pública del bucket '${bucket}'.`);
    }
    return data.publicUrl;
  }
}
