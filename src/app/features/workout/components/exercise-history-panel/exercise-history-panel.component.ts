import { Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ChartModule } from 'primeng/chart';
import { AthleteService } from '../../../../core/services/athlete.service';
import { AuthService } from '../../../../core/services/auth.service';
import { NetworkStatusService } from '../../../../core/services/network-status.service';
import {
  ExerciseHistorySession,
  ExerciseHistorySet,
  WorkoutSupabaseService,
} from '../../services/workout-supabase.service';
import {
  ExerciseTrackingType,
  formatDurationSeconds,
  formatTrackedSetSummary,
  resolveExerciseTrackingType,
} from '../../models/workout.models';

type HistoryChartMetric = 'weight_reps' | 'max_weight' | 'est_1rm' | 'volume';

@Component({
  selector: 'app-exercise-history-panel',
  standalone: true,
  imports: [CommonModule, ChartModule],
  template: `
    <div class="space-y-4">
      @if (!networkStatus.isOnline()) {
        <div class="py-10 px-4 text-center rounded-2xl bg-amber-50/70 border border-amber-200/80 space-y-2.5">
          <div class="w-11 h-11 mx-auto rounded-2xl bg-amber-500/15 text-amber-600 flex items-center justify-center">
            <i class="pi pi-wifi text-lg"></i>
          </div>
          <p class="text-xs font-black text-stone-800 uppercase">Sin conexión a internet</p>
          <p class="text-[11px] text-stone-600 max-w-xs mx-auto leading-relaxed">
            El historial y el gráfico de progreso de este ejercicio requieren conexión. Conéctate a internet para consultar tus datos.
          </p>
        </div>
      } @else if (isLoading()) {
        <div class="py-12 flex flex-col items-center justify-center gap-2.5 text-stone-400">
          <i class="pi pi-spin pi-spinner text-awakin-sun text-xl"></i>
          <span class="text-xs font-bold">Cargando tu historial...</span>
        </div>
      } @else if (sessions().length === 0) {
        <div class="py-10 px-4 text-center rounded-2xl bg-stone-50 border border-dashed border-stone-200 space-y-2">
          <div class="w-11 h-11 mx-auto rounded-2xl bg-awakin-sun/10 text-awakin-sun flex items-center justify-center">
            <i class="pi pi-chart-line text-lg"></i>
          </div>
          <p class="text-xs font-black text-stone-800 uppercase">Sin registros todavía</p>
          <p class="text-[11px] text-stone-500 max-w-xs mx-auto leading-relaxed">
            Aún no has completado sesiones con este ejercicio. Al finalizar tu entrenamiento verás aquí tu evolución de peso, repeticiones y récords personales.
          </p>
        </div>
      } @else {
        <!-- 1. TARJETAS DE RÉCORDS PERSONALES (PRs) -->
        @if (isCardioOrTime()) {
        <div class="grid grid-cols-3 gap-2">
          <div class="p-3 rounded-2xl bg-amber-50/70 border border-amber-200/70 text-center">
            <span class="text-[9px] font-black uppercase tracking-wider text-amber-700 block">Tiempo Máx</span>
            <span class="text-base font-black text-stone-900 mt-0.5 block">
              {{ formatDurationSeconds(cardioRecords().maxDurationSec) }}
            </span>
          </div>
          <div class="p-3 rounded-2xl bg-stone-50 border border-stone-200/80 text-center">
            <span class="text-[9px] font-black uppercase tracking-wider text-stone-500 block">{{ cardioRecords().thirdLabel }}</span>
            <span class="text-base font-black text-stone-900 mt-0.5 block">
              {{ cardioRecords().thirdValue }}
            </span>
          </div>
          <div class="p-3 rounded-2xl bg-emerald-50/70 border border-emerald-200/70 text-center">
            <span class="text-[9px] font-black uppercase tracking-wider text-emerald-700 block">Tiempo Total</span>
            <span class="text-base font-black text-stone-900 mt-0.5 block">
              {{ formatDurationSeconds(cardioRecords().totalDurationSec) }}
            </span>
          </div>
        </div>
        } @else {
        <div class="grid grid-cols-3 gap-2">
          <div class="p-3 rounded-2xl bg-amber-50/70 border border-amber-200/70 text-center">
            <span class="text-[9px] font-black uppercase tracking-wider text-amber-700 block">Peso Máx</span>
            <span class="text-base font-black text-stone-900 mt-0.5 block">
              {{ personalRecords().maxWeight | number:'1.0-1' }}
              <span class="text-[10px] font-bold text-stone-500">{{ displayUnit() }}</span>
            </span>
          </div>
          <div class="p-3 rounded-2xl bg-stone-50 border border-stone-200/80 text-center">
            <span class="text-[9px] font-black uppercase tracking-wider text-stone-500 block">1RM Est.</span>
            <span class="text-base font-black text-stone-900 mt-0.5 block">
              {{ personalRecords().best1RM | number:'1.0-1' }}
              <span class="text-[10px] font-bold text-stone-500">{{ displayUnit() }}</span>
            </span>
          </div>
          <div class="p-3 rounded-2xl bg-emerald-50/70 border border-emerald-200/70 text-center">
            <span class="text-[9px] font-black uppercase tracking-wider text-emerald-700 block">Máx Reps</span>
            <span class="text-base font-black text-stone-900 mt-0.5 block">
              {{ personalRecords().maxReps }}
              <span class="text-[10px] font-bold text-stone-500">reps</span>
            </span>
          </div>
        </div>
        }

        <!-- 2. GRÁFICO DE PROGRESIÓN CONTRA EL TIEMPO -->
        <div class="p-3.5 rounded-2xl bg-white border border-stone-200/90 shadow-2xs space-y-3">
          @if (!isCardioOrTime()) {
          <div class="flex items-center justify-between gap-2 flex-wrap">
            <div class="flex items-center gap-1 flex-wrap">
              @for (m of metricOptions; track m.id) {
                <button type="button" (click)="selectedMetric.set(m.id)"
                  class="px-2.5 py-1 rounded-lg text-[10px] font-black uppercase tracking-wider transition-all cursor-pointer"
                  [ngClass]="selectedMetric() === m.id
                    ? 'bg-stone-900 text-white shadow-2xs'
                    : 'bg-stone-100 text-stone-500 hover:bg-stone-200'">
                  {{ m.label }}
                </button>
              }
            </div>

            <div class="inline-flex p-0.5 rounded-lg bg-stone-100 border border-stone-200">
              <button type="button" (click)="displayUnit.set('lb')"
                class="px-2 py-0.5 rounded-md text-[9px] font-black cursor-pointer"
                [ngClass]="displayUnit() === 'lb' ? 'bg-white text-awakin-sun shadow-2xs' : 'text-stone-400'">
                LB
              </button>
              <button type="button" (click)="displayUnit.set('kg')"
                class="px-2 py-0.5 rounded-md text-[9px] font-black cursor-pointer"
                [ngClass]="displayUnit() === 'kg' ? 'bg-white text-awakin-sun shadow-2xs' : 'text-stone-400'">
                KG
              </button>
            </div>
          </div>
          } @else {
          <div class="flex items-center justify-between">
            <span class="text-[10px] font-black uppercase tracking-wider text-stone-500">
              Evolución de {{ effectiveTrackingType() === 'DURATION' ? 'Tiempo (seg)' : 'Tiempo (min)' }}
            </span>
          </div>
          }

          <div class="h-48 w-full">
            <p-chart type="line" [data]="chartData()" [options]="chartOptions()" height="190px" />
          </div>
        </div>

        <!-- 3. HISTORIAL DE SESIONES PASADAS -->
        <div class="space-y-2.5">
          <div class="flex items-center justify-between px-1">
            <span class="text-[10px] font-black uppercase tracking-widest text-stone-500">
              Sesiones registradas ({{ sessions().length }})
            </span>
          </div>

          @for (sess of sessions(); track sess.log_id + '_' + sess.workout_date) {
            @let sessMode = getSessionTrackingType(sess);
            <div class="p-3.5 rounded-2xl bg-stone-50 border border-stone-200/80 space-y-2">
              <div class="flex items-start justify-between gap-2">
                <div class="min-w-0">
                  <div class="text-xs font-black text-stone-900 truncate">{{ sess.routine_name }}</div>
                  <div class="text-[10px] font-bold text-stone-500 mt-0.5">
                    {{ sess.workout_date | date:'EEE d MMM yyyy' }}
                  </div>
                </div>
                <span class="px-2 py-0.5 rounded-lg bg-white border border-stone-200 text-[10px] font-black text-stone-700 shrink-0">
                  {{ getSessionSummary(sess) }}
                </span>
              </div>

              <div class="divide-y divide-stone-200/60">
                @for (s of getCompletedSets(sess); track s.set_number) {
                  <div class="py-1.5 flex items-center justify-between gap-2 text-xs">
                    <div class="flex items-center gap-2">
                      <span class="w-5 h-5 rounded-md bg-white border border-stone-200 text-[10px] font-black text-stone-600 flex items-center justify-center">
                        {{ s.set_number }}
                      </span>
                      @if (sessMode !== 'WEIGHT_REPS') {
                        <span class="font-black text-stone-900">{{ formatTrackedSetSummary(sessMode, s) }}</span>
                      } @else if (s.duration_seconds && !s.reps_completed) {
                        <span class="font-bold text-stone-800">{{ formatDuration(s.duration_seconds) }}</span>
                      } @else {
                        <span class="font-black text-stone-900">
                          {{ convertWeight(s.weight_used, s.weight_unit) | number:'1.0-1' }} {{ displayUnit() }}
                        </span>
                        <span class="text-stone-400 font-bold">×</span>
                        <span class="font-bold text-stone-700">{{ s.reps_completed }} reps</span>
                      }
                    </div>
                    <div class="flex items-center gap-1.5">
                      @if (isPersonalRecordSet(s)) {
                        <span class="px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-700 text-[9px] font-black uppercase">
                          PR
                        </span>
                      }
                      @if (s.set_type && s.set_type !== 'WORKING') {
                        <span class="px-1.5 py-0.5 rounded bg-stone-200/70 text-stone-600 text-[9px] font-bold uppercase">
                          {{ s.set_type }}
                        </span>
                      }
                    </div>
                  </div>
                }
              </div>
            </div>
          }
        </div>
      }
    </div>
  `,
})
export class ExerciseHistoryPanelComponent {
  private readonly workoutService = inject(WorkoutSupabaseService);
  private readonly athleteService = inject(AthleteService);
  private readonly authService = inject(AuthService);
  public readonly networkStatus = inject(NetworkStatusService);

  exerciseApiId = input<string | null>(null);
  exerciseName = input<string | null>(null);
  preferredUnit = input<'lb' | 'kg'>('lb');

  formatDurationSeconds = formatDurationSeconds;
  formatTrackedSetSummary = formatTrackedSetSummary;

  effectiveTrackingType = computed<ExerciseTrackingType>(() => {
    const list = this.sessions();
    const allSets = list.flatMap((sess) => this.getCompletedSets(sess));
    const explicitType = list.find((s) => s.tracking_type && s.tracking_type !== 'WEIGHT_REPS')?.tracking_type || null;
    return resolveExerciseTrackingType({
      tracking_type: explicitType,
      exercise_name: this.exerciseName(),
      sets: allSets,
    });
  });

  isCardioOrTime = computed<boolean>(() => this.effectiveTrackingType() !== 'WEIGHT_REPS');

  getSessionTrackingType(sess: ExerciseHistorySession): ExerciseTrackingType {
    return resolveExerciseTrackingType({
      tracking_type: sess.tracking_type || (this.effectiveTrackingType() !== 'WEIGHT_REPS' ? this.effectiveTrackingType() : null),
      exercise_name: this.exerciseName(),
      sets: sess.sets,
    });
  }

  isLoading = signal<boolean>(false);
  sessions = signal<ExerciseHistorySession[]>([]);
  selectedMetric = signal<HistoryChartMetric>('weight_reps');
  displayUnit = signal<'lb' | 'kg'>('lb');

  readonly metricOptions: Array<{ id: HistoryChartMetric; label: string }> = [
    { id: 'weight_reps', label: 'Peso + Reps' },
    { id: 'max_weight', label: 'Peso Máx' },
    { id: 'est_1rm', label: '1RM Est.' },
    { id: 'volume', label: 'Volumen' },
  ];

  private athleteId = computed(
    () =>
      this.athleteService.currentAthlete()?.id ||
      this.authService.currentSession()?.avatar?.id ||
      (typeof localStorage !== 'undefined' ? localStorage.getItem('awakin_active_athlete_id') : null) ||
      ''
  );

  constructor() {
    effect(() => {
      this.displayUnit.set(this.preferredUnit() || 'lb');
    });

    effect(() => {
      const online = this.networkStatus.isOnline();
      const aid = this.athleteId();
      const apiId = this.exerciseApiId();
      const name = this.exerciseName();
      untracked(() => {
        if (!online) {
          this.isLoading.set(false);
          return;
        }
        void this.loadHistory(aid, apiId, name);
      });
    });
  }

  private async loadHistory(
    athleteId: string,
    exerciseApiId: string | null,
    exerciseName: string | null
  ): Promise<void> {
    if (!athleteId || (!exerciseApiId && !exerciseName)) {
      this.sessions.set([]);
      return;
    }
    this.isLoading.set(true);
    try {
      const data = await this.workoutService.getExerciseHistory({
        athleteId,
        exerciseApiId,
        exerciseName,
      });
      this.sessions.set(data);
    } finally {
      this.isLoading.set(false);
    }
  }

  convertWeight(weight: number, fromUnit: 'lb' | 'kg'): number {
    const w = Number(weight || 0);
    const target = this.displayUnit();
    if (fromUnit === target) return w;
    return target === 'kg' ? w * 0.453592 : w * 2.20462;
  }

  getCompletedSets(sess: ExerciseHistorySession): ExerciseHistorySet[] {
    const completed = sess.sets.filter((s) => s.is_completed);
    return completed.length > 0 ? completed : sess.sets;
  }

  personalRecords = computed(() => {
    let maxWeight = 0;
    let best1RM = 0;
    let maxReps = 0;
    for (const sess of this.sessions()) {
      for (const s of this.getCompletedSets(sess)) {
        const w = this.convertWeight(s.weight_used, s.weight_unit);
        const r = Number(s.reps_completed || 0);
        if (w > maxWeight) maxWeight = w;
        if (r > maxReps) maxReps = r;
        const est1rm = r > 0 ? w * (1 + r / 30) : w;
        if (est1rm > best1RM) best1RM = est1rm;
      }
    }
    return {
      maxWeight: Math.round(maxWeight * 10) / 10,
      best1RM: Math.round(best1RM * 10) / 10,
      maxReps,
    };
  });

  cardioRecords = computed(() => {
    const mode = this.effectiveTrackingType();
    let maxDurationSec = 0;
    let totalDurationSec = 0;
    let maxLevel = 0;
    let maxSpeed = 0;
    let maxDistance = 0;
    let distanceUnit = 'km';

    for (const sess of this.sessions()) {
      for (const s of this.getCompletedSets(sess)) {
        const dur = Number(s.duration_seconds || 0);
        if (dur > maxDurationSec) maxDurationSec = dur;
        totalDurationSec += dur;
        const m = s.metrics || {};
        if (m['level'] != null && Number(m['level']) > maxLevel) maxLevel = Number(m['level']);
        if (m['speed'] != null && Number(m['speed']) > maxSpeed) maxSpeed = Number(m['speed']);
        if (m['distance'] != null && Number(m['distance']) > maxDistance) {
          maxDistance = Number(m['distance']);
          if (m['distance_unit']) distanceUnit = String(m['distance_unit']);
        }
      }
    }

    let thirdLabel = 'Sesiones';
    let thirdValue = `${this.sessions().length}`;
    if (mode === 'STAIRMASTER' && maxLevel > 0) {
      thirdLabel = 'Nivel Máx';
      thirdValue = `Niv. ${maxLevel}`;
    } else if (mode === 'TREADMILL' && maxSpeed > 0) {
      thirdLabel = 'Vel. Máx';
      thirdValue = `${maxSpeed}`;
    } else if (mode === 'CARDIO_DISTANCE' && maxDistance > 0) {
      thirdLabel = 'Dist. Máx';
      thirdValue = `${maxDistance} ${distanceUnit}`;
    }

    return { maxDurationSec, totalDurationSec, thirdLabel, thirdValue };
  });

  isPersonalRecordSet(s: ExerciseHistorySet): boolean {
    if (this.isCardioOrTime()) {
      const prDur = this.cardioRecords().maxDurationSec;
      return prDur > 0 && Number(s.duration_seconds || 0) >= prDur;
    }
    const pr = this.personalRecords().maxWeight;
    if (pr <= 0) return false;
    const w = Math.round(this.convertWeight(s.weight_used, s.weight_unit) * 10) / 10;
    return w >= pr && w > 0;
  }

  getSessionSummary(sess: ExerciseHistorySession): string {
    const mode = this.getSessionTrackingType(sess);
    const sets = this.getCompletedSets(sess);
    if (mode !== 'WEIGHT_REPS') {
      const totalSec = sets.reduce((acc, s) => acc + Number(s.duration_seconds || 0), 0);
      if (sets.length === 1) return formatTrackedSetSummary(mode, sets[0]);
      return totalSec > 0 ? `${sets.length} series · ${formatDurationSeconds(totalSec)}` : `${sets.length} series`;
    }
    let maxW = 0;
    let totalReps = 0;
    for (const s of sets) {
      const w = this.convertWeight(s.weight_used, s.weight_unit);
      if (w > maxW) maxW = w;
      totalReps += Number(s.reps_completed || 0);
    }
    if (maxW > 0) {
      return `${Math.round(maxW * 10) / 10} ${this.displayUnit()} · ${totalReps} reps`;
    }
    return `${totalReps} reps`;
  }

  formatDuration(sec: number): string {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return m > 0 ? `${m}m ${s}s` : `${s}s`;
  }

  private chronologicalSessions = computed(() => [...this.sessions()].reverse());

  chartData = computed(() => {
    const list = this.chronologicalSessions();
    const unit = this.displayUnit();
    const metric = this.selectedMetric();
    const mode = this.effectiveTrackingType();

    const labels = list.map((s) => {
      const d = new Date(s.workout_date);
      return isNaN(d.getTime())
        ? s.workout_date.slice(0, 10)
        : d.toLocaleDateString('es-DO', { day: 'numeric', month: 'short' });
    });

    if (mode !== 'WEIGHT_REPS') {
      const isSecondsMode = mode === 'DURATION';
      const durationSeries = list.map((sess) => {
        const totalSec = this.getCompletedSets(sess).reduce((acc, s) => acc + Number(s.duration_seconds || 0), 0);
        return isSecondsMode ? totalSec : Math.round((totalSec / 60) * 10) / 10;
      });
      return {
        labels,
        datasets: [
          {
            label: isSecondsMode ? 'Tiempo total (seg)' : 'Tiempo total (min)',
            data: durationSeries,
            borderColor: '#FE970A',
            backgroundColor: 'rgba(254, 151, 10, 0.16)',
            tension: 0.35,
            fill: true,
            pointRadius: 4,
            pointHoverRadius: 6,
            borderWidth: 2.5,
          },
        ],
      };
    }

    const maxWeights = list.map((sess) => {
      const vals = this.getCompletedSets(sess).map((s) => this.convertWeight(s.weight_used, s.weight_unit));
      return Math.round((vals.length ? Math.max(...vals) : 0) * 10) / 10;
    });

    const totalRepsList = list.map((sess) =>
      this.getCompletedSets(sess).reduce((acc, s) => acc + Number(s.reps_completed || 0), 0)
    );

    const best1RMList = list.map((sess) => {
      const vals = this.getCompletedSets(sess).map((s) => {
        const w = this.convertWeight(s.weight_used, s.weight_unit);
        const r = Number(s.reps_completed || 0);
        return r > 0 ? w * (1 + r / 30) : w;
      });
      return Math.round((vals.length ? Math.max(...vals) : 0) * 10) / 10;
    });

    const volumeList = list.map((sess) => {
      const vol = this.getCompletedSets(sess).reduce(
        (acc, s) => acc + this.convertWeight(s.weight_used, s.weight_unit) * Number(s.reps_completed || 0),
        0
      );
      return Math.round(vol);
    });

    if (metric === 'weight_reps') {
      return {
        labels,
        datasets: [
          {
            label: `Peso máx (${unit})`,
            data: maxWeights,
            yAxisID: 'y',
            borderColor: '#FE970A',
            backgroundColor: 'rgba(254, 151, 10, 0.14)',
            tension: 0.35,
            fill: true,
            pointRadius: 4,
            pointHoverRadius: 6,
            borderWidth: 2.5,
          },
          {
            label: 'Reps totales',
            data: totalRepsList,
            yAxisID: 'y1',
            borderColor: '#10B981',
            backgroundColor: 'rgba(16, 185, 129, 0.12)',
            tension: 0.35,
            fill: false,
            pointRadius: 4,
            pointHoverRadius: 6,
            borderWidth: 2,
            borderDash: [4, 3],
          },
        ],
      };
    }

    const singleSeries =
      metric === 'max_weight'
        ? { label: `Peso máx (${unit})`, data: maxWeights, color: '#FE970A', bg: 'rgba(254, 151, 10, 0.16)' }
        : metric === 'est_1rm'
          ? { label: `1RM estimado (${unit})`, data: best1RMList, color: '#6366F1', bg: 'rgba(99, 102, 241, 0.14)' }
          : { label: `Volumen (${unit})`, data: volumeList, color: '#10B981', bg: 'rgba(16, 185, 129, 0.14)' };

    return {
      labels,
      datasets: [
        {
          label: singleSeries.label,
          data: singleSeries.data,
          borderColor: singleSeries.color,
          backgroundColor: singleSeries.bg,
          tension: 0.35,
          fill: true,
          pointRadius: 4,
          pointHoverRadius: 6,
          borderWidth: 2.5,
        },
      ],
    };
  });

  chartOptions = computed(() => {
    const isDual = !this.isCardioOrTime() && this.selectedMetric() === 'weight_reps';
    return {
      responsive: true,
      maintainAspectRatio: false,
      interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: {
          display: isDual,
          position: 'bottom',
          labels: {
            boxWidth: 10,
            usePointStyle: true,
            color: '#57534e',
            font: { size: 10, weight: 'bold' },
          },
        },
      },
      scales: {
        x: {
          grid: { display: false },
          ticks: { color: '#78716c', font: { size: 10, weight: 'bold' } },
        },
        y: {
          type: 'linear',
          position: 'left',
          beginAtZero: true,
          grid: { color: 'rgba(120, 113, 108, 0.12)' },
          ticks: { color: '#78716c', font: { size: 10 } },
        },
        ...(isDual
          ? {
            y1: {
              type: 'linear',
              position: 'right',
              beginAtZero: true,
              grid: { drawOnChartArea: false },
              ticks: { color: '#10B981', font: { size: 10, weight: 'bold' } },
            },
          }
          : {}),
      },
    };
  });
}
