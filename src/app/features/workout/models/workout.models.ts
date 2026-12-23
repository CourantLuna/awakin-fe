import { ExerciseDetail } from './exercises.models';

export type WorkoutSetType =
  | 'WARMUP'
  | 'WORKING'
  | 'DROPSET'
  | 'FAILURE'
  | 'AMRAP'
  | 'SUPERSET';

export const WORKOUT_SET_TYPE_LABELS: Record<WorkoutSetType, { label: string; short: string; badgeClass: string }> = {
  WARMUP: { label: 'Calentamiento', short: 'C', badgeClass: 'bg-sky-50 text-sky-700 border-sky-200' },
  WORKING: { label: 'Efectiva', short: 'E', badgeClass: 'bg-amber-50 text-amber-800 border-amber-200' },
  DROPSET: { label: 'Drop Set', short: 'D', badgeClass: 'bg-purple-50 text-purple-700 border-purple-200' },
  FAILURE: { label: 'Al Fallo', short: 'F', badgeClass: 'bg-rose-50 text-rose-700 border-rose-200' },
  AMRAP: { label: 'AMRAP', short: 'A', badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  SUPERSET: { label: 'Superserie', short: 'S', badgeClass: 'bg-indigo-50 text-indigo-700 border-indigo-200' },
};

export type ExerciseTrackingType =
  | 'WEIGHT_REPS'
  | 'DURATION'
  | 'TREADMILL'
  | 'STAIRMASTER'
  | 'CARDIO_DISTANCE';

export interface ExerciseSetMetrics {
  incline?: number | null;
  speed?: number | null;
  speed_unit?: string | null;
  level?: number | null;
  floors?: number | null;
  distance?: number | null;
  distance_unit?: string | null;
}

export function normalizeTrackingType(val?: string | null): ExerciseTrackingType {
  const s = String(val || 'WEIGHT_REPS').trim().toUpperCase();
  if (s === 'DURATION' || s === 'TREADMILL' || s === 'STAIRMASTER' || s === 'CARDIO_DISTANCE') {
    return s;
  }
  return 'WEIGHT_REPS';
}

export function inferTrackingType(
  name?: string | null,
  targetMuscle?: string | null,
  equipment?: string | null
): ExerciseTrackingType {
  const n = String(name || '').toLowerCase();
  const t = String(targetMuscle || '').toLowerCase();
  const eq = String(equipment || '').toLowerCase();

  if (/treadmill|caminadora|cinta\s+de\s+correr|run\s+on\s+incline/.test(n)) return 'TREADMILL';
  if (/stair|escaladora|stepmill|step\s*mill|climber/.test(n)) return 'STAIRMASTER';
  if (/plank|plancha|wall\s*sit|dead\s*hang|hollow\s*hold|isom[eé]tric|estiramiento|\bhold\b/.test(n)) return 'DURATION';
  if (
    t.includes('cardio') ||
    /bike|bici|cycling|stationary|elliptical|el[ií]ptica|rowing|remo\s+erg|ergometer|jump\s*rope|saltar\s+cuerda|\brun\b|\brunning\b|\bjog\b|\bsprint\b|ski\s*erg|assault|airbike/.test(n) ||
    eq === 'elliptical machine' ||
    eq === 'stationary bike' ||
    eq === 'stepmill machine'
  ) {
    return eq === 'stepmill machine' ? 'STAIRMASTER' : 'CARDIO_DISTANCE';
  }
  return 'WEIGHT_REPS';
}

/**
 * Resuelve el modo de seguimiento efectivo de un ejercicio en cualquier vista
 * (detalle público, detalle privado, edición o historial), combinando:
 * 1) tracking_type guardado en BD (si no es WEIGHT_REPS),
 * 2) métricas o duración reales guardadas en las series,
 * 3) inferencia por nombre / músculo / equipo para registros antiguos sin tracking_type.
 */
export function resolveExerciseTrackingType(ex: {
  tracking_type?: string | null;
  exercise_name?: string | null;
  target_muscle?: string | null;
  equipment?: string | null;
  sets?: Array<{
    duration_seconds?: number | null;
    reps_completed?: number | null;
    weight_used?: number | null;
    metrics?: ExerciseSetMetrics | null;
  }> | null;
} | null | undefined): ExerciseTrackingType {
  if (!ex) return 'WEIGHT_REPS';
  const explicit = normalizeTrackingType(ex.tracking_type);
  if (explicit !== 'WEIGHT_REPS') return explicit;

  const sets = ex.sets || [];
  const hasTreadmillMetrics = sets.some((s) => s?.metrics && (s.metrics.incline != null || s.metrics.speed != null));
  if (hasTreadmillMetrics) return 'TREADMILL';

  const hasStairMetrics = sets.some((s) => s?.metrics && s.metrics.floors != null);
  if (hasStairMetrics) return 'STAIRMASTER';

  const hasDistanceMetrics = sets.some((s) => s?.metrics && s.metrics.distance != null);
  if (hasDistanceMetrics) return 'CARDIO_DISTANCE';

  const inferred = inferTrackingType(ex.exercise_name, ex.target_muscle, ex.equipment);
  const hasLevelMetrics = sets.some((s) => s?.metrics && s.metrics.level != null);
  if (hasLevelMetrics) {
    return inferred === 'STAIRMASTER' || inferred === 'CARDIO_DISTANCE' ? inferred : 'STAIRMASTER';
  }

  const hasDuration = sets.some((s) => Number(s?.duration_seconds || 0) > 0);
  if (hasDuration) {
    return inferred !== 'WEIGHT_REPS' ? inferred : 'DURATION';
  }

  // Si tracking_type no vino guardado en BD (null/undefined), inferir por nombre/músculo/equipo
  if (!ex.tracking_type && inferred !== 'WEIGHT_REPS') {
    return inferred;
  }

  return 'WEIGHT_REPS';
}

export function formatDurationSeconds(seconds?: number | null): string {
  const total = Math.max(0, Math.round(Number(seconds || 0)));
  if (total <= 0) return '-';
  if (total < 60) return `${total}s`;
  const mins = Math.floor(total / 60);
  const rem = total % 60;
  return rem > 0 ? `${mins}m ${rem}s` : `${mins} min`;
}

export function formatTrackedSetSummary(
  trackingType: string | null | undefined,
  set: {
    target_reps?: string | null;
    reps_completed?: number | null;
    target_weight?: number | null;
    weight_used?: number | null;
    weight_unit?: string | null;
    duration_seconds?: number | null;
    metrics?: ExerciseSetMetrics | null;
  }
): string {
  const mode = normalizeTrackingType(trackingType);
  const m = set.metrics || {};

  if (mode === 'DURATION') return formatDurationSeconds(set.duration_seconds);
  if (mode === 'TREADMILL') {
    const parts: string[] = [];
    if (set.duration_seconds) parts.push(formatDurationSeconds(set.duration_seconds));
    if (m.incline != null && m.incline !== ('' as any)) parts.push(`Incl. ${m.incline}`);
    if (m.speed != null && m.speed !== ('' as any)) parts.push(`Vel. ${m.speed}`);
    return parts.length > 0 ? parts.join(' · ') : '-';
  }
  if (mode === 'STAIRMASTER') {
    const parts: string[] = [];
    if (set.duration_seconds) parts.push(formatDurationSeconds(set.duration_seconds));
    if (m.level != null && m.level !== ('' as any)) parts.push(`Niv. ${m.level}`);
    if (m.floors != null && m.floors !== ('' as any)) parts.push(`${m.floors} pisos`);
    return parts.length > 0 ? parts.join(' · ') : '-';
  }
  if (mode === 'CARDIO_DISTANCE') {
    const parts: string[] = [];
    if (set.duration_seconds) parts.push(formatDurationSeconds(set.duration_seconds));
    if (m.distance != null && m.distance !== ('' as any)) parts.push(`${m.distance} ${m.distance_unit || 'km'}`);
    if (m.level != null && m.level !== ('' as any)) parts.push(`Niv. ${m.level}`);
    return parts.length > 0 ? parts.join(' · ') : '-';
  }

  const reps = set.reps_completed != null ? `${set.reps_completed}` : (set.target_reps || '-');
  const weight = set.weight_used != null ? set.weight_used : set.target_weight;
  const weightTxt = weight ? ` · ${weight} ${set.weight_unit || 'lb'}` : '';
  return `${reps} reps${weightTxt}`;
}

export interface WorkoutRoutineSet {
  id: string;
  routine_exercise_id: string;
  set_number: number;
  set_type: WorkoutSetType;
  target_reps: string;
  target_weight?: number | null;
  weight_unit: 'lb' | 'kg';
  rpe?: number | null;
  duration_seconds?: number | null;
  metrics?: ExerciseSetMetrics | null;
}

export interface WorkoutRoutineExercise {
  id: string;
  routine_id: string;
  exercise_api_id?: string | null;
  is_custom: boolean;
  exercise_name?: string | null;
  target_muscle?: string | null;
  secondary_muscles: string[];
  equipment?: string | null;
  tracking_type?: ExerciseTrackingType | null;
  media_urls: string[];
  rest_seconds: number;
  notes?: string | null;
  group_id?: string | null;
  group_title?: string | null;
  group_rest_seconds?: number | null;
  sort_order: number;
  sets: WorkoutRoutineSet[];
  // Resuelto en runtime desde ExerciseApiService cuando is_custom === false
  apiDetail?: ExerciseDetail | null;
}

export interface WorkoutRoutine {
  id: string;
  name: string;
  description?: string | null;
  banner_url?: string | null;
  created_by?: string | null;
  kin_id?: string | null;
  is_active: boolean;
  exercises: WorkoutRoutineExercise[];
  // Metadata derivada para UI
  day_of_week?: number | null;
  total_sets?: number;
  focus_muscles?: string[];
  estimated_minutes?: number;
}

export interface WorkoutPlanRoutine {
  id: string;
  plan_id: string;
  routine_id: string;
  day_of_week: number; // 1 (Lunes) .. 7 (Domingo)
  sort_order: number;
  routine?: WorkoutRoutine;
}

export interface WorkoutPlan {
  id: string;
  name: string;
  description?: string | null;
  banner_url?: string | null;
  start_date: string;
  end_date: string;
  created_by?: string | null;
  kin_id?: string | null;
  is_active: boolean;
  plan_routines: WorkoutPlanRoutine[];
}

export interface WorkoutLogSet {
  id?: string;
  log_exercise_id?: string;
  set_number: number;
  set_type: WorkoutSetType;
  reps_completed: number;
  weight_used: number;
  weight_unit: 'lb' | 'kg';
  is_completed: boolean;
  rpe?: number | null;
  duration_seconds?: number | null;
  metrics?: ExerciseSetMetrics | null;
}

export interface WorkoutLogExercise {
  id?: string;
  log_id?: string;
  exercise_api_id?: string | null;
  is_custom: boolean;
  exercise_name: string;
  target_muscle?: string | null;
  secondary_muscles: string[];
  equipment?: string | null;
  tracking_type?: ExerciseTrackingType | null;
  media_urls: string[];
  rest_seconds: number;
  notes?: string | null;
  group_id?: string | null;
  group_title?: string | null;
  group_rest_seconds?: number | null;
  sort_order: number;
  sets: WorkoutLogSet[];
  image_url?: string;
  gif_url?: string;
  instruction_steps?: string[];
}

export interface WorkoutLog {
  id: string;
  athlete_id: string;
  plan_id?: string | null;
  routine_id?: string | null;
  routine_name: string;
  routine_description?: string | null;
  workout_date: string;
  duration_minutes: number;
  location?: string | null;
  photo_url?: string | null;
  total_volume: number;
  volume_unit: 'lb' | 'kg';
  total_sets: number;
  sets_by_muscle: Record<string, number>;
  notes?: string | null;
  is_active?: boolean;
  created_at?: string;
  exercises?: WorkoutLogExercise[];
}

export interface ActiveSessionSet {
  set_number: number;
  set_type: WorkoutSetType;
  target_reps: string;
  reps_completed: number;
  weight_used: number;
  weight_unit: 'lb' | 'kg';
  is_completed: boolean;
  duration_seconds?: number | null;
  duration_minutes?: number | null;
  metrics?: ExerciseSetMetrics;
  prev_weight?: number | null;
  prev_reps?: number | null;
  prev_weight_unit?: 'lb' | 'kg' | null;
  prev_duration_seconds?: number | null;
  _manualWeightEdited?: boolean;
  _manualRepsEdited?: boolean;
}

export interface ActiveSessionExercise {
  tempId: string;
  exercise_api_id?: string | null;
  is_custom: boolean;
  exercise_name: string;
  target_muscle: string;
  secondary_muscles: string[];
  equipment: string;
  tracking_type?: ExerciseTrackingType;
  image_url?: string;
  gif_url?: string;
  instruction_steps?: string[];
  media_urls: string[];
  rest_seconds: number;
  notes?: string | null;
  group_id?: string | null;
  group_title?: string | null;
  group_rest_seconds?: number | null;
  sets: ActiveSessionSet[];
}

export const WEEK_DAY_LABELS: Record<number, { short: string; name: string }> = {
  1: { short: 'L', name: 'Lunes' },
  2: { short: 'M', name: 'Martes' },
  3: { short: 'X', name: 'Miércoles' },
  4: { short: 'J', name: 'Jueves' },
  5: { short: 'V', name: 'Viernes' },
  6: { short: 'S', name: 'Sábado' },
  7: { short: 'D', name: 'Domingo' },
};
