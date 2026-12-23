import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { KinService, PublicWorkoutResponse } from '../../core/services/kin.service';
import { AuthService } from '../../core/services/auth.service';
import {
  WorkoutLog,
  WorkoutLogExercise,
  formatTrackedSetSummary,
  resolveExerciseTrackingType,
} from './models/workout.models';
import { WorkoutSupabaseService } from './services/workout-supabase.service';
import {
  WorkoutMiniBodyMapComponent,
  WorkoutMuscleLegendItem,
  getAwakinSunTone,
} from './components/body-map/workout-mini-body-map.component';
import { BodyMapGender } from './components/body-map/body-map.component';
import { getEquipmentMeta } from './components/exercise-gallery-drawer/equipment-icons';
import { getCompactSetDisplay } from './components/set-type-sheet/set-type-sheet.component';

@Component({
  selector: 'app-public-workout-detail',
  standalone: true,
  imports: [CommonModule, RouterLink, WorkoutMiniBodyMapComponent],
  templateUrl: './public-workout-detail.component.html',
})
export class PublicWorkoutDetailComponent implements OnInit {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly kinService = inject(KinService);
  private readonly authService = inject(AuthService);
  private readonly workoutSupabase = inject(WorkoutSupabaseService);

  loading = signal<boolean>(true);
  error = signal<string | null>(null);
  data = signal<PublicWorkoutResponse | null>(null);
  copiedLink = signal<boolean>(false);
  lightboxUrl = signal<string | null>(null);
  inspectedExercise = signal<WorkoutLogExercise | null>(null);

  getCompactSetDisplay = getCompactSetDisplay;
  formatTrackedSetSummary = formatTrackedSetSummary;
  resolveExerciseTrackingType = resolveExerciseTrackingType;

  isLoggedIn = computed(() => this.authService.isAuthenticated());

  workout = computed<WorkoutLog | null>(() => this.data()?.workout_log || null);
  athlete = computed(() => this.data()?.athlete || null);
  kin = computed(() => this.data()?.kin || null);

  athleteGender = computed<BodyMapGender>(() => {
    const a = this.athlete();
    const raw = (a?.gender || a?.sexo || a?.genero || '').toLowerCase().trim();
    if (raw === 'female' || raw === 'f' || raw === 'mujer' || raw === 'femenino') {
      return 'female';
    }
    return 'male';
  });

  athleteInitials = computed(() => {
    const a = this.athlete();
    const name = (a?.full_name || a?.username || 'AW').trim();
    const parts = name.split(/\s+/).filter(Boolean);
    if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
    return name.slice(0, 2).toUpperCase();
  });

  formattedDuration = computed(() => {
    const mins = Math.max(1, Math.round(this.workout()?.duration_minutes || 0));
    if (mins >= 60) {
      const h = Math.floor(mins / 60);
      const m = mins % 60;
      return m > 0 ? `${h}h ${m}min` : `${h}h`;
    }
    return `${mins} min`;
  });

  muscleBreakdown = computed<WorkoutMuscleLegendItem[]>(() => {
    const log = this.workout();
    if (!log) return [];
    const muscleMap = new Map<string, number>();

    if (log.exercises && log.exercises.length > 0) {
      for (const ex of log.exercises) {
        const completedCount = (ex.sets || []).filter((s) => s.is_completed !== false).length;
        if (completedCount === 0) continue;
        const key = this.translateMuscleName(ex.target_muscle || 'General');
        muscleMap.set(key, (muscleMap.get(key) || 0) + completedCount);
      }
    }
    if (muscleMap.size === 0 && log.sets_by_muscle) {
      for (const [k, count] of Object.entries(log.sets_by_muscle)) {
        if (count > 0) {
          const key = this.translateMuscleName(k);
          muscleMap.set(key, (muscleMap.get(key) || 0) + count);
        }
      }
    }
    const list = Array.from(muscleMap.entries())
      .map(([muscle, sets]) => ({ muscle, sets }))
      .sort((a, b) => b.sets - a.sets);
    if (list.length === 0) return [];
    const maxSets = Math.max(...list.map((i) => i.sets), 1);
    return list.map((i) => {
      const tone = getAwakinSunTone(i.sets, maxSets);
      return { muscle: i.muscle, sets: i.sets, color: tone.color, levelLabel: tone.levelLabel };
    });
  });

  private readonly muscleTranslations: Record<string, string> = {
    chest: 'Pecho',
    pectorals: 'Pecho',
    pectoral: 'Pecho',
    'upper chest': 'Pecho superior',
    'mid-lower-pectoralis': 'Pecho medio/bajo',
    'upper-pectoralis': 'Pecho superior',
    delts: 'Hombros',
    deltoids: 'Hombros',
    deltoid: 'Hombros',
    shoulders: 'Hombros',
    'front-shoulders': 'Hombro anterior',
    'anterior-deltoid': 'Hombro anterior',
    'lateral-deltoid': 'Hombro lateral',
    'posterior-deltoid': 'Hombro posterior',
    'rear-shoulders': 'Hombro posterior',
    back: 'Espalda',
    lats: 'Dorsales',
    'latissimus dorsi': 'Dorsales',
    'upper back': 'Espalda alta',
    'lower back': 'Zona lumbar',
    lowerback: 'Zona lumbar',
    'lower-spine': 'Zona lumbar',
    'upper-spine': 'Columna cervical/torácica',
    traps: 'Trapecios',
    trapezius: 'Trapecios',
    'upper-trapezius': 'Trapecio superior',
    'upper-trapzeius': 'Trapecio superior',
    'traps-middle': 'Trapecio medio',
    'lower-trapezius': 'Trapecio inferior',
    scapula: 'Escápula',
    rhomboids: 'Romboides',
    biceps: 'Bíceps',
    'long-head-bicep': 'Bíceps',
    'short-head-bicep': 'Bíceps',
    triceps: 'Tríceps',
    'medial-head-triceps': 'Tríceps',
    'lateral-head-triceps': 'Tríceps',
    'long-head-triceps': 'Tríceps',
    forearms: 'Antebrazos',
    wrist: 'Muñeca',
    abs: 'Abdomen',
    abdominals: 'Abdomen',
    core: 'Core / Abdomen',
    obliques: 'Oblicuos',
    quads: 'Cuádriceps',
    quadriceps: 'Cuádriceps',
    'inner-quadricep': 'Cuádriceps',
    'outer-quadricep': 'Cuádriceps',
    'rectus-femoris': 'Cuádriceps',
    hamstrings: 'Isquiotibiales',
    'medial-hamstrings': 'Isquiotibiales',
    'lateral-hamstrings': 'Isquiotibiales',
    glutes: 'Glúteos',
    gluteus: 'Glúteos',
    'gluteus-maximus': 'Glúteos',
    'gluteus-medius': 'Glúteo medio',
    calves: 'Pantorrillas',
    gastrocnemius: 'Gemelos',
    soleus: 'Sóleo',
    adductors: 'Aductores',
    abductors: 'Abductores',
    'inner-thigh': 'Aductores',
    cardio: 'Cardio',
    general: 'General',
  };

  ngOnInit(): void {
    const id = this.route.snapshot.paramMap.get('id');
    if (!id) {
      this.error.set('Enlace de entrenamiento inválido.');
      this.loading.set(false);
      return;
    }

    this.kinService.getPublicWorkoutDetail(id).subscribe({
      next: async (res) => {
        if (res?.workout_log) {
          try {
            await this.workoutSupabase.enrichWorkoutLogsMedia([res.workout_log]);
          } catch {
            // Continuar con los datos base si falla la hidratación de media
          }
        }
        this.data.set(res);
        this.loading.set(false);
      },
      error: () => {
        this.error.set('No encontramos este entrenamiento o ya no está disponible.');
        this.loading.set(false);
      },
    });
  }

  translateMuscleName(raw: string | null | undefined): string {
    if (!raw) return 'General';
    const clean = raw.trim().toLowerCase().replace(/_/g, '-');
    if (this.muscleTranslations[clean]) return this.muscleTranslations[clean];
    const rawLower = raw.trim().toLowerCase();
    if (this.muscleTranslations[rawLower]) return this.muscleTranslations[rawLower];
    return raw.charAt(0).toUpperCase() + raw.slice(1);
  }

  translateEquipmentName(raw: string | null | undefined): string {
    if (!raw) return 'Peso Corporal';
    return getEquipmentMeta(raw).label;
  }

  async copyPublicUrl(): Promise<void> {
    if (typeof window === 'undefined') return;
    try {
      await navigator.clipboard.writeText(window.location.href);
      this.copiedLink.set(true);
      setTimeout(() => this.copiedLink.set(false), 2500);
    } catch {
      // Ignorar si no hay permiso de portapapeles
    }
  }

  openAthleteProfile(): void {
    const username = this.athlete()?.username;
    const id = this.athlete()?.id;
    const target = username ? `@${username}` : id;
    if (target) {
      this.router.navigate(['/avatar', target]);
    }
  }
}
