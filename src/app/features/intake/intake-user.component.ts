import { Component, ElementRef, computed, OnInit, signal, ViewChild, inject, effect, untracked } from '@angular/core';
import { DragDropModule } from '@angular/cdk/drag-drop';
import { CommonModule } from '@angular/common';
import { DomSanitizer, SafeHtml } from '@angular/platform-browser';
import { Subscription, firstValueFrom } from 'rxjs';
import { ChartModule } from 'primeng/chart';
import { PrimeNGModule } from '../../shared/prime-ng.module';
import * as htmlToImage from 'html-to-image';
import { captureStoryNodeAsPng, fetchImageAsDataUrl } from '../../core/helpers/image-data-url.helper';

export interface StoryShareData {
  photoUrl: string;
  photoUrls?: string[];
  dateFormatted: string;
  mealTitle: string;
  dishName: string;
  emoji: string;
  portionText: string;
  kcal: number;
  protein: number;
  carbs: number;
  fat: number;
  ingredients?: any[] | null;
  dishId?: string;
  dishes?: { name: string; portionText: string; kcal: number }[];
}
import {
  CalendarDay,
  WeekCalendarHeaderComponent,
} from '../../components/week-calendar/week-calendar-header.component';
import { IntakeScaleWidgetComponent } from './components/intake-scale-widget/intake-scale-widget';
import { calculateLooseIngredientMacros } from '../../core/helpers/nutrition-optimizer';
import { ProtocolMatrixDrawer } from './components/protocol-matrix-drawer/protocol-matrix-drawer';
import { ShoppingListDrawer } from './components/shopping-list-drawer/shopping-list-drawer';
import { RecipeDetailsModal } from './components/recipe-details-modal/recipe-details-modal';
import { FoodStoryModalComponent, translateMealType } from './components/food-story-modal/food-story-modal.component';
import { AthleteRecipeBooksModalComponent } from './components/athlete-recipe-books-modal/athlete-recipe-books-modal.component';
import { SupplementGuideDrawerComponent } from './components/supplement-guide-drawer/supplement-guide-drawer.component';
import {
  MealPrepBaseIngredient,
  MealPrepCalculatorModalComponent,
  MealPrepSource,
} from './components/meal-prep-calculator-modal/meal-prep-calculator-modal.component';
import { ResolvedSupplementItem, SupplementService } from '../../core/services/supplement.service';
import { supabaseClient } from '../../core/services/supabase.service';
import { buildMacroExchangeHtml, generateMacroExchangePdfBlob } from '../../core/helpers/macro-exchange-pdf.helper';
import { exportWeeklyMenusPdf, exportWeeklyScheduleTablePdf } from '../../core/helpers/weekly-plan-pdf.helper';
import {
  WeeklyTemplate,
  MenuPlan,
  DayAssignment,
  ManualMenuSelection,
  DishItem,
  CatalogIngredient,
  FormattedRecordIngredient,
  ManualIngredientRow,
  FoodPhotoEstimationResult,
  ResolvedCustomNutrition,
} from './models/intake.models';
import { FormsModule } from '@angular/forms';
import { IntakeService, determineCoverIcon } from '../../core/services/intake.service';
import { AthleteService } from '../../core/services/athlete.service';
import { AuthService } from '../../core/services/auth.service';
import { normalizeSearchText } from '../../core/helpers/search-normalize.helper';
import { ThemeService } from '../../core/services/theme.service';
import { StreakService, formatToDateKey } from '../../core/services/streak.service';
import { IntakeTopBar } from '../../components/intake-top-bar/intake-top-bar';
import {
  Ingredient,
  formatQuantity,
  toFraction,
  applyOptimizationToDish,
  getGramsForQuantity,
  calculateIngredientMacros,
} from '../../core/helpers/nutrition-optimizer';
import { IntakeLoaderComponent } from '../../components/intake-loader/intake-loader-component';
import { RecipeImagePipe } from '../../core/services/recipe-image-cache.service';

// 1. Tipos de comida del protocolo
export type MealType =
  | 'BREAKFAST'
  | 'LUNCH'
  | 'DINNER'
  | 'SNACK_AM'
  | 'SNACK_PM'
  | 'SNACK_EXTRA'
  | 'DRINK'
  | 'OTHER';

export interface MealConfig {
  type: MealType;
  title: string;
  icon: string;
  badgeBg: string;
}

export const MEAL_DEFINITIONS: Record<MealType, MealConfig> = {
  BREAKFAST: {
    type: 'BREAKFAST',
    title: 'Desayuno',
    icon: 'pi pi-sun',
    badgeBg: 'bg-amber-500/10 text-amber-600 border-amber-200/50',
  },
  SNACK_AM: {
    type: 'SNACK_AM',
    title: 'Snack Mañana',
    icon: 'pi pi-apple',
    badgeBg: 'bg-emerald-500/10 text-emerald-600 border-emerald-200/50',
  },
  LUNCH: {
    type: 'LUNCH',
    title: 'Almuerzo',
    icon: 'pi pi-compass',
    badgeBg: 'bg-orange-500/10 text-orange-600 border-orange-200/50',
  },
  SNACK_PM: {
    type: 'SNACK_PM',
    title: 'Snack Tarde',
    icon: 'pi pi-bolt',
    badgeBg: 'bg-purple-500/10 text-purple-600 border-purple-200/50',
  },
  DINNER: {
    type: 'DINNER',
    title: 'Cena',
    icon: 'pi pi-moon',
    badgeBg: 'bg-indigo-500/10 text-indigo-600 border-indigo-200/50',
  },
  SNACK_EXTRA: {
    type: 'SNACK_EXTRA',
    title: 'Snack Extra',
    icon: 'pi pi-star',
    badgeBg: 'bg-pink-500/10 text-pink-600 border-pink-200/50',
  },
  DRINK: {
    type: 'DRINK',
    title: 'Bebidas',
    icon: 'pi pi-filter',
    badgeBg: 'bg-cyan-500/10 text-cyan-600 border-cyan-200/50',
  },
  OTHER: {
    type: 'OTHER',
    title: 'Otro',
    icon: 'pi pi-ellipsis-h',
    badgeBg: 'bg-slate-500/10 text-slate-600 border-slate-200/50',
  },
};

// Modelo de alimento
export interface FoodItem {
  id: string;
  name: string;
  emoji: string;
  mealType: MealType;
  category?: string;
  portion: number;
  unit: string;
  kcal: number;
  protein: number;
  carbs: number;
  fat: number;
  isLogged: boolean;
  coverImageUrl?: string | null;
  dishItem?: DishItem;
}

@Component({
  selector: 'app-intake-user',
  standalone: true,
  imports: [
    CommonModule,
    ChartModule,
    PrimeNGModule,
    WeekCalendarHeaderComponent,
    IntakeScaleWidgetComponent,
    DragDropModule,
    ProtocolMatrixDrawer,
    ShoppingListDrawer,
    RecipeDetailsModal,
    FoodStoryModalComponent,
    AthleteRecipeBooksModalComponent,
    SupplementGuideDrawerComponent,
    MealPrepCalculatorModalComponent,
    FormsModule,
    IntakeTopBar,
    IntakeLoaderComponent,
    RecipeImagePipe
  ],
  templateUrl: './intake-user.component.html',
})
export class IntakeUserComponent implements OnInit {
  public athleteService = inject(AthleteService);
  public authService = inject(AuthService);
  public intakeService = inject(IntakeService);
  public streakService = inject(StreakService);
  public supplementService = inject(SupplementService);
  isLoading = signal(true);
  isRecipeBooksModalOpen = signal(false);
  isSupplementGuideOpen = signal(false);
  isMealPrepModalOpen = signal(false);
  mealPrepSource = signal<MealPrepSource | null>(null);
  hasAssignedRecipeBooks = signal(false);

  private readonly loadSupplementsGuideEffect = effect(() => {
    const athId = this.currentAthleteId();
    if (!athId) return;
    untracked(() => {
      void this.supplementService.loadActiveGuide(athId);
    });
  });

  private readonly loadSupplementsLogsEffect = effect(() => {
    const athId = this.currentAthleteId();
    const date = this.selectedDate();
    if (!athId || !date) return;
    const dateKey = formatToDateKey(date);
    untracked(() => {
      void this.supplementService.loadDailyLogs(athId, dateKey);
    });
  });

  public onToggleSupplement(item: ResolvedSupplementItem): void {
    if (!this.canLogForSelectedDate()) return;
    const athId = this.currentAthleteId();
    if (!athId) return;
    const dateKey = formatToDateKey(this.selectedDate());
    void this.supplementService.toggleSupplementTaken(athId, item, dateKey);
  }

  public getAthleteFullName(): string {
    const a = this.athleteService.currentAthlete();
    return [a?.first_name, a?.last_name].filter(Boolean).join(' ').trim() || a?.username || '';
  }

  public getKinCoachName(): string {
    const kin = this.athleteKin();
    if (!kin) return '';
    if (kin.head_coach_name) return kin.head_coach_name;
    const firstInst = kin.instructors?.[0];
    if (!firstInst) return '';
    return [firstInst.first_name, firstInst.last_name].filter(Boolean).join(' ').trim() || firstInst.username || '';
  }

  private readonly checkAssignedRecipeBooksEffect = effect(() => {
    const athId = this.athleteService.currentAthlete()?.id;
    if (!athId) return;
    untracked(async () => {
      try {
        const { count } = await supabaseClient
          .from('athlete_recipe_books')
          .select('id', { count: 'exact', head: true })
          .eq('athlete_id', athId)
          .eq('is_active', true);
        this.hasAssignedRecipeBooks.set((count || 0) > 0);
      } catch {
        this.hasAssignedRecipeBooks.set(false);
      }
    });
  });
  private loadingStartTime = Date.now();
  private loadingTimer: any = null;

  public startLoading() {
    clearTimeout(this.loadingTimer);
    this.loadingStartTime = Date.now();
    this.isLoading.set(true);
  }

  public stopLoading(minDurationMs: number = 1000) {
    clearTimeout(this.loadingTimer);
    const elapsed = Date.now() - this.loadingStartTime;
    const remaining = Math.max(0, minDurationMs - elapsed);

    this.loadingTimer = setTimeout(() => {
      this.isLoading.set(false);
    }, remaining);
  }


  readonly Math = Math;

  currentAthleteId = computed(() => {
    return (
      this.athleteService.currentAthlete()?.id ||
      this.authService.currentSession()?.avatar?.id ||
      localStorage.getItem('awakin_active_athlete_id')
    );
  });

  athleteKin = computed(() => {
    return this.athleteService.currentAthlete()?.kin || null;
  });

  activeTemplateId = computed(() => this.activeWeeklyPlan()?.id || null);

  streak = computed(() => this.streakService.currentStreak());
  weekDays = signal<CalendarDay[]>([]); // Se llenará dinámicamente
  selectedDay = signal<CalendarDay | null>(null);
  selectedDate = signal<Date>(new Date());

  // Validación de rango permitido para registrar/marcar alimentos:
  // - No se permite en días futuros (diffDays > 0)
  // - No se permite en días anteriores que pasen de 7 días (diffDays < -7)
  // - Días permitidos: hoy y los 7 días anteriores (-7 <= diff <= 0)
  dateLogStatus = computed(() => {
    const sel = new Date(this.selectedDate());
    sel.setHours(0, 0, 0, 0);

    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const diffMs = sel.getTime() - today.getTime();
    const diffDays = Math.round(diffMs / (1000 * 60 * 60 * 24));

    if (diffDays > 0) {
      return {
        canLog: false,
        reason: 'future' as const,
        message: 'No se puede agregar ni marcar comida de días futuros.',
      };
    }
    if (diffDays < -7) {
      return {
        canLog: false,
        reason: 'expired' as const,
        message: 'No se puede agregar ni marcar comida de más de 7 días anteriores.',
      };
    }
    return {
      canLog: true,
      reason: 'valid' as const,
      message: '',
    };
  });

  canLogForSelectedDate = computed(() => this.dateLogStatus().canLog);

  // Modal de detalles de receta
  selectedDishForDetails = signal<DishItem | null>(null);
  isRecipeDetailsOpen = signal<boolean>(false);

  // Datos Gráfico
  macroData: any;
  macroOptions: any;
  caloriesTarget = 2200;

  formatDateYMD(d: Date): string {
    const year = d.getFullYear();
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }

  onDateSelected(date: Date) {
    this.selectedDate.set(new Date(date));
    this.selectedDay.set({
      date: date.getDate(),
      fullDate: new Date(date),
      dayName: new Intl.DateTimeFormat('es-ES', { weekday: 'narrow' }).format(date).toUpperCase(),
      status: 'none',
    });
    this.startLoading();
    this.loadDayRecords();
  }

  loadDayRecords() {
    const athlete = this.athleteService.currentAthlete();
    const email = athlete?.email || this.authService.currentSession()?.avatar?.email || 'heydi0811@gmail.com';
    const curDateStr = this.formatDateYMD(this.selectedDate());

    this.intakeService.loadFoodRecords(email, curDateStr).subscribe({
      next: (records) => {
        const regMap: Record<string, any> = {};
        const logMap: Record<string, boolean> = { ...this.loggedFoodMap() };
        const fetchedCustomFoods: Array<FoodItem & { targetDate: string }> = [];

        if (Array.isArray(records)) {
          if (records.length > 0) {
            this.streakService.addActiveDate(curDateStr);
          }
          for (const rec of records) {
            const prefix = `${curDateStr}_`;
            let foodId = rec.id_original;
            if (rec.id_original && rec.id_original.startsWith(prefix)) {
              foodId = rec.id_original.substring(prefix.length);
            }
            if (foodId) {
              regMap[foodId] = rec;
              const logKey = `${curDateStr}_${foodId}`;
              logMap[logKey] = !!rec.is_active;

              // Si es un registro libre/custom (fuera de platillos del plan), reconstruir FoodItem
              if (foodId.startsWith('custom_') || rec.adherencia === 'FREE' || (!foodId.startsWith('dish_') && !foodId.startsWith('loose_'))) {
                const mt: MealType = (rec.tipo_comida?.toUpperCase() as MealType) || 'SNACK_PM';
                fetchedCustomFoods.push({
                  id: foodId,
                  targetDate: curDateStr,
                  name: rec.plato_estimado || rec.notas || `Registro de ${mt}`,
                  emoji:
                    mt === 'BREAKFAST'
                      ? '🍳'
                      : mt === 'LUNCH'
                        ? '🍲'
                        : mt === 'DINNER'
                          ? '🥗'
                          : mt === 'DRINK'
                            ? '🥤'
                            : '🥪',
                  mealType: mt,
                  portion: 1,
                  unit: 'porción',
                  kcal: Math.round(Number(rec.calorias || 0)),
                  protein: Math.round(Number(rec.proteinas || 0)),
                  carbs: Math.round(Number(rec.carbohidratos || 0)),
                  fat: Math.round(Number(rec.grasas || 0)),
                  isLogged: !!rec.is_active,
                  coverImageUrl: rec.foto_url || null,
                });
              }
            }
          }
        }
        this.registeredRecords.set(regMap);
        this.loggedFoodMap.set(logMap);

        if (fetchedCustomFoods.length > 0) {
          this.additionalMockFoods.update((existing) => {
            const others = existing.filter((f) => f.targetDate !== curDateStr);
            return [...others, ...fetchedCustomFoods];
          });
        }
        this.stopLoading(2000);
      },
      error: (err) => {
        console.error('Error cargando registros nutricionales:', err);
        this.stopLoading(2000);
      },
    });
  }

  // Historial completo de registros nutricionales del atleta
  nutritionHistoryRecords = signal<any[]>([]);

  loadNutritionHistory() {
    const athlete = this.athleteService.currentAthlete();
    const email = athlete?.email || this.authService.currentSession()?.avatar?.email || 'heydi0811@gmail.com';
    this.intakeService.loadFoodRecords(email).subscribe({
      next: (records) => {
        if (Array.isArray(records)) {
          this.nutritionHistoryRecords.set(records);
        }
      },
      error: (err) => console.error('Error cargando historial nutricional:', err),
    });
  }

  // Días que tienen registros nutricionales (solo sombreado nutricional para Intake)
  intakeActiveDates = computed<Set<string>>(() => {
    const dates = new Set<string>();
    for (const r of this.nutritionHistoryRecords()) {
      if (r.is_active === false) continue;
      let key = '';
      if (r.id_original) {
        const match = r.id_original.match(/^(\d{4}-\d{2}-\d{2})/);
        if (match) key = match[1];
      }
      if (!key && r.timestamp) {
        key = formatToDateKey(r.timestamp);
      }
      if (key) dates.add(key);
    }
    // Optimistic: si para el día seleccionado hay al menos una comida activa en el mapa local
    const curDateStr = this.formatDateYMD(this.selectedDate());
    const regRecords = Object.values(this.registeredRecords());
    if (regRecords.some((r: any) => r && r.is_active !== false)) {
      dates.add(curDateStr);
    }
    return dates;
  });

  // Días en que se completó todo el plan al 100% sin salirse (verde esmeralda en Intake)
  intakePerfectDates = computed<Set<string>>(() => {
    const perfectDates = new Set<string>();
    const records = this.nutritionHistoryRecords();

    // Agrupar registros activos por fecha (YYYY-MM-DD)
    const dayMap = new Map<string, any[]>();
    for (const r of records) {
      if (r.is_active === false) continue;
      let key = '';
      if (r.id_original) {
        const match = r.id_original.match(/^(\d{4}-\d{2}-\d{2})/);
        if (match) key = match[1];
      }
      if (!key && r.timestamp) {
        key = formatToDateKey(r.timestamp);
      }
      if (!key) continue;
      if (!dayMap.has(key)) {
        dayMap.set(key, []);
      }
      dayMap.get(key)!.push(r);
    }

    // Integrar registros del día seleccionado si existen
    const curDateStr = this.formatDateYMD(this.selectedDate());
    const curDayRegs = Object.values(this.registeredRecords()).filter((r: any) => r && r.is_active !== false);
    if (curDayRegs.length > 0 && !dayMap.has(curDateStr)) {
      dayMap.set(curDateStr, curDayRegs);
    }

    const templates = this.weeklyTemplates();
    const menus = this.availableMenus();

    for (const [dateKey, dayRecords] of dayMap.entries()) {
      if (dayRecords.length === 0) continue;

      // 1. Debe haber cumplido todas las comidas al 100% sin salirse
      const hasCheatsOrAdaptation = dayRecords.some(
        (r) => r.adherencia === 'FREE' || r.adherencia === 'ADAPTATION'
      );
      if (hasCheatsOrAdaptation) continue;

      const all100 = dayRecords.every((r) => r.adherencia === '100' || r.adherencia === 100);
      if (!all100) continue;

      // 2. Si hay plan semanal configurado para este día con platillos, verificar que se haya completado el plan
      let plan = templates.find((p) => p.startDate && p.endDate && dateKey >= p.startDate && dateKey <= p.endDate);
      if (!plan) {
        plan = templates.find((p) => p.isActive) || templates[0];
      }

      let plannedDishesCount = 0;
      if (plan && plan.assignments) {
        const parts = dateKey.split('-').map(Number);
        const d = new Date(parts[0], parts[1] - 1, parts[2]);
        const dayIdx = (d.getDay() + 6) % 7;
        const assignment = plan.assignments[dayIdx];
        if (assignment) {
          const menu = assignment.menu || (assignment.menuId ? menus.find((m) => String(m.id) === String(assignment.menuId)) : null);
          if (menu) {
            plannedDishesCount = (menu.dishes?.length || 0) + (menu.looseIngredients?.length || 0);
          }
        }
      }

      // Si hay alimentos planificados para el día, el usuario debió completar al menos el número de alimentos planificados
      if (plannedDishesCount > 0 && dayRecords.length < plannedDishesCount) {
        continue;
      }

      perfectDates.add(dateKey);
    }

    return perfectDates;
  });

  private lastLoadedAthleteId: string | null = null;

  constructor() {
    effect(() => {
      const ath = this.athleteService.currentAthlete();
      const athleteId = ath?.id || this.currentAthleteId();
      if (!athleteId) return;

      if (athleteId !== this.lastLoadedAthleteId) {
        this.lastLoadedAthleteId = athleteId;
        untracked(() => {
          this.startLoading();
          this.intakeService.loadAvailableMenus(athleteId).subscribe();
          this.intakeService.loadWeeklyPlansForAthlete(athleteId).subscribe({
            next: () => this.stopLoading(2000),
            error: () => this.stopLoading(2000),
          });
          if (!this.athleteService.currentRecords()) {
            this.athleteService.loadAthleteRecords(athleteId);
          }
          if (!this.athleteService.currentNutritionProtocol()) {
            this.athleteService.loadNutritionProtocol(athleteId);
          }
          this.athleteService.getNutritionPreferences(athleteId).subscribe({
            next: (prefs) => {
              const hasAll = Boolean(
                (prefs?.favorite_proteins?.length || 0) > 0 &&
                  (prefs?.favorite_carbs?.length || 0) > 0 &&
                  (prefs?.favorite_fats?.length || 0) > 0,
              );
              this.hasMacroPreferences.set(hasAll);
              this.macroPreferencesLoaded.set(true);
            },
            error: () => {
              this.hasMacroPreferences.set(false);
              this.macroPreferencesLoaded.set(true);
            },
          });
          this.loadDayRecords();
          this.loadNutritionHistory();
        });
      }
    });
  }

  activeWeeklyPlan = computed<WeeklyTemplate | null>(() => {
    const plans = this.weeklyTemplates();
    if (!plans || plans.length === 0) return null;

    const activePlans = plans.filter((p) => p.isActive !== false);
    if (activePlans.length === 0) return null;

    const selDate = this.selectedDate();
    const dateStr = this.formatDateYMD(selDate);

    // Busca entre planes ACTIVOS cuyo rango de fechas cubra la fecha seleccionada
    const matchingPlans = activePlans.filter((p) => {
      if (!p.startDate || !p.endDate) return false;
      return dateStr >= p.startDate && dateStr <= p.endDate;
    });

    if (matchingPlans.length > 0) {
      // Si coinciden varios (ej. de coach y personal), priorizar el personal del atleta o el más reciente
      const personal = matchingPlans.find((p) => !p.isFromCoach);
      return personal || matchingPlans[matchingPlans.length - 1];
    }

    // Fallback si la fecha no cae en ningún rango definido: tomar el plan activo más reciente
    return activePlans[activePlans.length - 1];
  });

  currentDayIndex = computed<number>(() => {
    const d = this.selectedDate();
    return (d.getDay() + 6) % 7; // Lunes=0, Domingo=6
  });

  currentDayMenu = computed<MenuPlan | null>(() => {
    const plan = this.activeWeeklyPlan();
    if (!plan || !plan.assignments) return null;

    const dayIdx = this.currentDayIndex();
    const assignment = plan.assignments[dayIdx];
    if (!assignment) return null;
    if (assignment.menu) return assignment.menu;
    if (!assignment.menuId) return null;

    return this.availableMenus().find((m) => String(m.id) === String(assignment.menuId)) || null;
  });

  // Metas nutricionales independientes del perfil / protocolo (Hardcodeadas por ahora, desacopladas del menú)
  // Valores definidos: Goal = 2100 kcal, Maint = 1850 kcal, TBM = 1450 kcal (Protocolo: Superávit)
  readonly defaultProfileNutrition = {
    calories: 2100,
    protein: 150,
    carbs: 250,
    fats: 55,
    tbm: 1450,
    maintenance: 1850,
  };

  // Protocolo nutricional activo del atleta desde Supabase
  activeNutritionProtocol = this.athleteService.currentNutritionProtocol;

  // Metas nutricionales diarias conectadas al protocolo activo
  dailyGoalCalories = computed<number>(() => this.activeNutritionProtocol()?.goal_kcal ?? 2100);
  dailyGoalProtein = computed<number>(() => Math.round(Number(this.activeNutritionProtocol()?.protein_target_g ?? 150)));
  dailyGoalCarbs = computed<number>(() => Math.round(Number(this.activeNutritionProtocol()?.carbs_target_g ?? 250)));
  dailyGoalFats = computed<number>(() => Math.round(Number(this.activeNutritionProtocol()?.fats_target_g ?? 55)));
  currentProtocolType = computed<string | null>(() => this.activeNutritionProtocol()?.protocol ?? null);

  // Set Points del protocolo (TBM, Goal, Maint = TDEE)
  minBasal = computed<number>(() => this.athleteService.currentTmb()?.kcal ?? 1450);
  targetGoal = computed<number>(() => this.dailyGoalCalories());
  maintenanceLevel = computed<number>(() => this.athleteService.currentTdee() ?? 1850);

  // En intake-user.component.ts
  currentLabel = signal<string>('Hoy');

  // Label dinámico para el selector de plan según el día seleccionado en el header calendar
  planLabel = computed(() => {
    const label = this.currentLabel()?.trim() || 'Hoy';
    const lower = label.toLowerCase();
    if (lower === 'hoy') return 'Plan de Hoy';
    if (lower === 'ayer') return 'Plan de Ayer';
    if (lower === 'mañana') return 'Plan de Mañana';
    const capitalized = label.charAt(0).toUpperCase() + label.slice(1);
    return `Plan del ${capitalized}`;
  });

  // 2. CONTROL DE DRAWERS Y ACCIONES RÁPIDAS
  isMatrixOpen = signal<boolean>(false);
  isShoppingListModalOpen = signal<boolean>(false);
  private sanitizer = inject(DomSanitizer);
  private themeService = inject(ThemeService);
  generatingMacroPdf = signal<boolean>(false);
  hasMacroPreferences = signal<boolean>(false);
  macroPreferencesLoaded = signal<boolean>(false);
  hasWeeklyPlans = computed(() => (this.weeklyTemplates()?.length || 0) > 0);
  exportingActiveMenusPdf = signal<boolean>(false);
  exportingActiveSchedulePdf = signal<boolean>(false);
  macroExchangePreviewHtml = signal<SafeHtml | null>(null);
  macroExchangePreviewFilename = signal<string>('tabla-macros.pdf');
  sharingMacroPdf = signal<boolean>(false);
  @ViewChild('macroExchangeIframe') macroExchangeIframe?: ElementRef<HTMLIFrameElement>;
  quickActionToast = signal<string | null>(null);

  openFuelMatrix() {
    this.isMatrixOpen.set(true);
  }

  openRecipeBookComingSoon() {
    this.quickActionToast.set('Recetario disponible muy pronto.');
    setTimeout(() => this.quickActionToast.set(null), 2600);
  }

  private getKinPdfBranding() {
    const kin = this.themeService.activeKin() || this.athleteService.currentAthlete()?.kin;
    return {
      kinName: kin?.team_name || null,
      kinLogoUrl: kin?.team_logo_url || null,
      primaryColor: this.themeService.kinPrimaryColor(),
      secondaryColor: this.themeService.kinSecondaryColor(),
    };
  }

  async exportActivePlanMenusPdf() {
    const plan = this.activeWeeklyPlan();
    if (!plan) {
      this.quickActionToast.set('No hay un plan semanal en curso disponible.');
      setTimeout(() => this.quickActionToast.set(null), 2600);
      return;
    }
    if (this.exportingActiveMenusPdf()) return;
    this.exportingActiveMenusPdf.set(true);
    try {
      await exportWeeklyMenusPdf(plan, this.availableMenus(), this.getKinPdfBranding());
    } finally {
      this.exportingActiveMenusPdf.set(false);
    }
  }

  async exportActivePlanSchedulePdf() {
    const plan = this.activeWeeklyPlan();
    if (!plan) {
      this.quickActionToast.set('No hay un plan semanal en curso disponible.');
      setTimeout(() => this.quickActionToast.set(null), 2600);
      return;
    }
    if (this.exportingActiveSchedulePdf()) return;
    this.exportingActiveSchedulePdf.set(true);
    try {
      await exportWeeklyScheduleTablePdf(plan, this.availableMenus(), this.getKinPdfBranding());
    } finally {
      this.exportingActiveSchedulePdf.set(false);
    }
  }

  async generateMacroExchangePdf() {
    if (this.generatingMacroPdf()) return;
    const athlete = this.athleteService.currentAthlete();
    if (!athlete?.id) return;

    this.generatingMacroPdf.set(true);
    try {
      let ingredients = this.catalogIngredients();
      if (!ingredients || ingredients.length === 0) {
        ingredients = await firstValueFrom(this.intakeService.loadCatalogIngredients());
      }

      const prefs = await firstValueFrom(this.athleteService.getNutritionPreferences(athlete.id));
      const proto = this.activeNutritionProtocol();
      const totalP = this.dailyGoalProtein();
      const totalC = this.dailyGoalCarbs();
      const totalF = this.dailyGoalFats();

      const rawDist = [...(proto?.athlete_meal_macro_distributions || [])].sort(
        (a, b) => Number(a.sort_order || 0) - Number(b.sort_order || 0)
      );
      const dist =
        rawDist.length > 0
          ? rawDist
          : [
              { meal_type: 'DESAYUNO', protein_pct: 25, carbs_pct: 25, fats_pct: 25, sort_order: 1 },
              { meal_type: 'ALMUERZO', protein_pct: 30, carbs_pct: 35, fats_pct: 30, sort_order: 2 },
              { meal_type: 'MERIENDA_PM', protein_pct: 15, carbs_pct: 15, fats_pct: 15, sort_order: 3 },
              { meal_type: 'CENA', protein_pct: 30, carbs_pct: 25, fats_pct: 30, sort_order: 4 },
            ];

      const distributeGramsExact = (totalG: number, pcts: number[]): number[] => {
        if (pcts.length === 0) return [];
        const target = Math.max(0, Math.round(totalG));
        const raw = pcts.map((pct) => (target * Math.max(0, Number(pct || 0))) / 100);
        const floors = raw.map((v) => Math.floor(v));
        let remainder = target - floors.reduce((a, b) => a + b, 0);
        if (remainder > 0) {
          const order = raw
            .map((v, idx) => ({ idx, frac: v - floors[idx] }))
            .sort((a, b) => b.frac - a.frac);
          for (let k = 0; k < order.length && remainder > 0; k++) {
            floors[order[k].idx] += 1;
            remainder--;
          }
        }
        return floors;
      };

      const pAlloc = distributeGramsExact(totalP, dist.map((r) => Number(r.protein_pct || 0)));
      const cAlloc = distributeGramsExact(totalC, dist.map((r) => Number(r.carbs_pct || 0)));
      const fAlloc = distributeGramsExact(totalF, dist.map((r) => Number(r.fats_pct || 0)));

      const meals = dist.map((row, idx) => {
        const p = pAlloc[idx] ?? 0;
        const c = cAlloc[idx] ?? 0;
        const f = fAlloc[idx] ?? 0;
        return {
          meal_type: row.meal_type,
          label: translateMealType(row.meal_type),
          protein_g: p,
          carbs_g: c,
          fats_g: f,
          kcal: p * 4 + c * 4 + f * 9,
        };
      });

      const protocolKey = (proto?.protocol || 'MAINTENANCE').toUpperCase();
      const protocolLabelMap: Record<string, string> = {
        DEFICIT: 'Déficit Calórico',
        SURPLUS: 'Superávit (Volumen)',
        RECOMPOSITION: 'Recomposición',
        MAINTENANCE: 'Mantenimiento',
      };

      const fullName = `${athlete.first_name || ''} ${athlete.last_name || ''}`.trim() || athlete.username || 'atleta';
      const html = buildMacroExchangeHtml(
        {
          kin: {
            team_name: athlete.kin?.team_name || 'AWAKIN',
            team_logo_url: athlete.kin?.team_logo_url || null,
            primary_color: athlete.kin?.primary_color || '#FE970A',
            secondary_color: athlete.kin?.secondary_color || '#1c1917',
          },
          athlete: {
            full_name: fullName,
            username: athlete.username,
            protocol_key: protocolKey,
            protocol_label: protocolLabelMap[protocolKey] || protocolKey,
            diet_name: 'Personalizada',
          },
          meals,
          onboarding: {
            favorite_proteins: prefs.favorite_proteins || [],
            favorite_carbs: prefs.favorite_carbs || [],
            favorite_fats: prefs.favorite_fats || [],
          },
          ingredients: ingredients || [],
          customRows: Array.isArray((proto as any)?.custom_macro_table)
            ? (proto as any).custom_macro_table
            : null,
        },
        { hideInternalToolbar: true }
      );

      const safeSlug = fullName
        .toLowerCase()
        .replace(/[^a-z0-9]+/gi, '-')
        .replace(/(^-|-$)/g, '');
      this.macroExchangePreviewFilename.set(`tabla-macros-${safeSlug || 'awakin'}.pdf`);
      this.macroExchangePreviewHtml.set(this.sanitizer.bypassSecurityTrustHtml(html));
      if (typeof document !== 'undefined') {
        document.body.style.overflow = 'hidden';
      }
    } catch {
      this.quickActionToast.set('No se pudo generar la tabla de macros en este momento.');
      setTimeout(() => this.quickActionToast.set(null), 3000);
    } finally {
      this.generatingMacroPdf.set(false);
    }
  }

  public closeMacroExchangePreview(): void {
    this.macroExchangePreviewHtml.set(null);
    if (typeof document !== 'undefined') {
      document.body.style.overflow = '';
    }
  }

  private getMacroExchangeSheetElement(): HTMLElement | null {
    const doc = this.macroExchangeIframe?.nativeElement?.contentDocument;
    return (doc?.querySelector('.sheet') as HTMLElement) || null;
  }

  private triggerPdfDownload(blob: Blob, filename: string): void {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  }

  public async shareMacroExchangePdf(): Promise<void> {
    if (this.sharingMacroPdf()) return;
    const sheet = this.getMacroExchangeSheetElement();
    if (!sheet) return;

    this.sharingMacroPdf.set(true);
    try {
      const blob = await generateMacroExchangePdfBlob(sheet);
      const filename = this.macroExchangePreviewFilename();
      const file = new File([blob], filename, { type: 'application/pdf' });
      const nav = navigator as any;

      if (typeof nav?.share === 'function' && (!nav.canShare || nav.canShare({ files: [file] }))) {
        await nav.share({
          title: 'Tabla de Equivalencias por Macro',
          text: 'Mi tabla de equivalencias por macro · AWAKIN',
          files: [file],
        });
      } else {
        this.triggerPdfDownload(blob, filename);
        this.quickActionToast.set('PDF descargado. Ya puedes compartirlo.');
        setTimeout(() => this.quickActionToast.set(null), 2800);
      }
    } catch (err: any) {
      if (err?.name !== 'AbortError') {
        this.quickActionToast.set('No se pudo compartir el PDF en este dispositivo.');
        setTimeout(() => this.quickActionToast.set(null), 3000);
      }
    } finally {
      this.sharingMacroPdf.set(false);
    }
  }

  public async downloadMacroExchangePdf(): Promise<void> {
    if (this.sharingMacroPdf()) return;
    const sheet = this.getMacroExchangeSheetElement();
    if (!sheet) return;

    this.sharingMacroPdf.set(true);
    try {
      const blob = await generateMacroExchangePdfBlob(sheet);
      this.triggerPdfDownload(blob, this.macroExchangePreviewFilename());
    } catch {
      this.quickActionToast.set('No se pudo descargar el PDF.');
      setTimeout(() => this.quickActionToast.set(null), 3000);
    } finally {
      this.sharingMacroPdf.set(false);
    }
  }

  // ==========================================
  // NUEVO: SISTEMA DE PIVOT TÁCTICO (Daily Override)
  // ==========================================

  // 1. Simulamos que el sistema detectó que hoy (según la matriz) toca el Menú 1
  baselineMenuId = signal<string | null>('1');

  // 2. El menú que realmente rige HOY (por defecto es el baseline, pero el usuario puede cambiarlo)
  activeMenuForToday = signal<string | null>(this.baselineMenuId());

  // 3. Función que se dispara al cambiar el menú desde el tag
  onDailyMenuChange(newMenuId: string) {
    this.activeMenuForToday.set(newMenuId);
    console.log('⚡ PIVOT TÁCTICO: Hoy aplicaremos el protocolo:', newMenuId);

    // Aquí en el futuro llamarías a tu API:
    // this.foodService.getSuggestionsForMenu(newMenuId).subscribe(...)
  }

  // NUEVO: Método para volver al plan asignado por el Coach/Matriz
  resetToBaseline() {
    this.activeMenuForToday.set(this.baselineMenuId());
    console.log('🔄 PIVOT CANCELADO: Volviendo al plan sugerido:', this.baselineMenuId());
  }

  // ==========================================
  // PROTOCOLO: MOTOR DE LISTA DE COMPRAS
  // ==========================================

  manualSelections = signal<ManualMenuSelection[]>([]);
  selectedDishForShoppingList = signal<DishItem | null>(null);
  selectedWeeklyPlanIdForShoppingList = signal<string | null>(null);

  // Este método abre el Drawer de Compras Inteligente (por plan semanal o receta específica)
  openShoppingListModal(payload?: DishItem | { weeklyPlanId: string } | void) {
    if (payload && typeof payload === 'object' && 'weeklyPlanId' in payload) {
      this.selectedDishForShoppingList.set(null);
      this.selectedWeeklyPlanIdForShoppingList.set(payload.weeklyPlanId || null);
    } else if (payload && typeof payload === 'object' && 'id' in payload) {
      this.selectedWeeklyPlanIdForShoppingList.set(null);
      this.selectedDishForShoppingList.set({ ...payload });
    } else {
      this.selectedDishForShoppingList.set(null);
      this.selectedWeeklyPlanIdForShoppingList.set(null);
    }

    this.isShoppingListModalOpen.set(true);
  }

  getManualSelection(menuId: string): ManualMenuSelection | undefined {
    return this.manualSelections().find((s) => s.menuId === menuId);
  }

  toggleManualSelection(menuId: string) {
    this.manualSelections.update((sels) =>
      sels.map((s) => (s.menuId === menuId ? { ...s, selected: !s.selected } : s)),
    );
  }

  updateManualQuantity(menuId: string, delta: number, event: Event) {
    event.stopPropagation(); // Evitamos que el click del botón afecte otras áreas
    this.manualSelections.update((sels) =>
      sels.map((s) => {
        if (s.menuId === menuId) {
          const newQuantity = Math.max(1, s.quantity + delta);
          // Si sube la cantidad, marcamos el checkbox automáticamente por UX
          return { ...s, quantity: newQuantity, selected: true };
        }
        return s;
      }),
    );
  }

  generateFromWeekly() {
    console.log('Generando Lista desde Organización Semanal', this.weeklyTemplates());
    // TODO: Enviar a tu servicio/backend
    this.isShoppingListModalOpen.set(false);
  }

  generateFromManual() {
    const selected = this.manualSelections().filter((s) => s.selected);
    console.log('Generando Lista desde Selección Manual', selected);
    // TODO: Enviar a tu servicio/backend
    this.isShoppingListModalOpen.set(false);
  }

  // Catálogo de Menús Diarios y Plantillas Semanales reactivas desde IntakeService
  availableMenus = this.intakeService.availableMenus;
  weeklyTemplates = this.intakeService.weeklyPlans;


  openDayMenuIndex = signal<number | null>(null);

  // Definiciones de tipos de comida y configuración activa (mockup con las 5 opciones)
  mealDefinitions = MEAL_DEFINITIONS;

  // Formateadores culinarios para porciones e ingredientes sin decimales
  formatQuantity = formatQuantity;
  toFraction = toFraction;

  // Mapa de registro mock de alimentos (clave: fecha_idAlimento)
  loggedFoodMap = signal<Record<string, boolean>>({});
  additionalMockFoods = signal<Array<FoodItem & { targetDate: string }>>([]);

  getLogKey(foodId: string, date?: Date): string {
    const d = date || this.selectedDate();
    return `${this.formatDateYMD(d)}_${foodId}`;
  }

  isFoodLogged(foodId: string): boolean {
    return !!this.loggedFoodMap()[this.getLogKey(foodId)];
  }

  // Comidas reactivas sincronizadas con el menú del día seleccionado en el calendario
  foodItems = computed<FoodItem[]>(() => {
    const menu = this.currentDayMenu();
    const curDateStr = this.formatDateYMD(this.selectedDate());
    const recordsMap = this.registeredRecords();
    const items: FoodItem[] = [];

    if (menu) {
      if (menu.dishes && menu.dishes.length > 0) {
        for (const dish of menu.dishes) {
          const fid = `dish_${dish.dishId || dish.id}_${dish.mealType}`;
          const isLogged = this.isFoodLogged(fid);
          const rec = recordsMap[fid];
          const useSavedValues = isLogged && !!rec && (rec.adherencia === 'ADAPTATION' || rec.calorias != null);
          items.push({
            id: fid,
            name: (useSavedValues && rec.plato_estimado) ? rec.plato_estimado : dish.name,
            emoji: determineCoverIcon(dish.name, dish.tags || [dish.mealType]),
            coverImageUrl: dish.coverImageUrl,
            mealType: (useSavedValues && rec.tipo_comida ? (rec.tipo_comida.toUpperCase() as MealType) : null) || (dish.mealType?.toUpperCase() as MealType) || 'LUNCH',
            portion: dish.portions || 1,
            unit: 'porción',
            kcal: Math.round(Number(useSavedValues ? rec.calorias : (dish.totalCalories || 0))),
            protein: Math.round(Number(useSavedValues ? rec.proteinas : (dish.totalProtein || 0))),
            carbs: Math.round(Number(useSavedValues ? rec.carbohidratos : (dish.totalCarbs || 0))),
            fat: Math.round(Number(useSavedValues ? rec.grasas : (dish.totalFats || 0))),
            isLogged,
            dishItem: dish,
          });
        }
      }

      if (menu.looseIngredients && menu.looseIngredients.length > 0) {
        for (const ing of menu.looseIngredients) {
          const fid = `loose_${ing.id || ing.name}_${ing.mealType}`;
          const isLogged = this.isFoodLogged(fid);
          const rec = recordsMap[fid];
          const useSavedValues = isLogged && !!rec && (rec.adherencia === 'ADAPTATION' || rec.calorias != null);
          const scaled = calculateLooseIngredientMacros(ing);
          const catMatch = this.catalogIngredients().find(
            (c) => (ing.ingredientId && String(c.id) === String(ing.ingredientId)) || c.name.toLowerCase() === (ing.name || '').toLowerCase()
          );
          const ingCover =
            (ing as any).coverImageUrl ||
            (ing as any).imageUrl ||
            (ing as any).foto_url ||
            (ing as any).photo_urls?.[0] ||
            (catMatch as any)?.photo_urls?.[0] ||
            (catMatch as any)?.cover_image_url ||
            null;
          items.push({
            id: fid,
            name: (useSavedValues && rec.plato_estimado) ? rec.plato_estimado : ing.name,
            emoji: determineCoverIcon(ing.name, [ing.mealType]),
            coverImageUrl: ingCover,
            mealType: (useSavedValues && rec.tipo_comida ? (rec.tipo_comida.toUpperCase() as MealType) : null) || (ing.mealType?.toUpperCase() as MealType) || 'SNACK_PM',
            portion: ing.quantity || 1,
            unit: ing.unit || 'g',
            kcal: Math.round(Number(useSavedValues ? rec.calorias : scaled.calories)),
            protein: Math.round(Number(useSavedValues ? rec.proteinas : scaled.protein)),
            carbs: Math.round(Number(useSavedValues ? rec.carbohidratos : scaled.carbs)),
            fat: Math.round(Number(useSavedValues ? rec.grasas : scaled.fat)),
            isLogged,
          });
        }
      }
    }

    const extra = this.additionalMockFoods()
      .filter((f) => f.targetDate === curDateStr)
      .map((f) => ({
        ...f,
        isLogged: this.isFoodLogged(f.id),
      }));

    items.push(...extra);

    // Reconstruir cualquier registro guardado en BD (ej. dish_ o loose_ de un menú/plan anterior) que no esté en el menú actual
    const existingIds = new Set(items.map((it) => it.id));
    for (const [fid, rec] of Object.entries(recordsMap)) {
      if (!rec || rec.is_active === false || existingIds.has(fid)) continue;
      const mt: MealType = (rec.tipo_comida?.toUpperCase() as MealType) || 'SNACK_PM';
      const name = rec.plato_estimado || rec.notas || `Registro de ${mt}`;
      items.push({
        id: fid,
        name,
        emoji: determineCoverIcon(name, [mt]),
        coverImageUrl: rec.foto_url || null,
        mealType: mt,
        portion: 1,
        unit: 'porción',
        kcal: Math.round(Number(rec.calorias || 0)),
        protein: Math.round(Number(rec.proteinas || 0)),
        carbs: Math.round(Number(rec.carbohidratos || 0)),
        fat: Math.round(Number(rec.grasas || 0)),
        isLogged: this.isFoodLogged(fid),
      });
    }

    return items;
  });

  configuredMealTypes = computed<MealType[]>(() => {
    const defaultTypes: MealType[] = ['BREAKFAST', 'SNACK_AM', 'LUNCH', 'SNACK_PM', 'DINNER'];
    const activeFoodMealTypes = new Set(this.foodItems().map((f) => f.mealType));
    const all = [...defaultTypes];
    for (const mt of ['SNACK_EXTRA', 'DRINK'] as MealType[]) {
      if (activeFoodMealTypes.has(mt) && !all.includes(mt)) {
        all.push(mt);
      }
    }
    return all;
  });

  // Cálculos de macros y calorías totales registrados (dinámicos para el scale-widget)
  totalLoggedCalories = computed(() =>
    Math.round(
      this.foodItems()
        .filter((f) => f.isLogged)
        .reduce((sum, f) => sum + f.kcal, 0),
    ),
  );

  totalLoggedProtein = computed(() =>
    Math.round(
      this.foodItems()
        .filter((f) => f.isLogged)
        .reduce((sum, f) => sum + f.protein, 0),
    ),
  );

  totalLoggedCarbs = computed(() =>
    Math.round(
      this.foodItems()
        .filter((f) => f.isLogged)
        .reduce((sum, f) => sum + f.carbs, 0),
    ),
  );

  totalLoggedFat = computed(() =>
    Math.round(
      this.foodItems()
        .filter((f) => f.isLogged)
        .reduce((sum, f) => sum + f.fat, 0),
    ),
  );

  getFoodsForMeal(type: MealType): FoodItem[] {
    return this.foodItems().filter((f) => f.mealType === type);
  }

  getMealTotals(type: MealType) {
    const foods = this.getFoodsForMeal(type);
    return {
      kcal: foods.reduce((sum, f) => sum + f.kcal, 0),
      protein: foods.reduce((sum, f) => sum + f.protein, 0),
      carbs: foods.reduce((sum, f) => sum + f.carbs, 0),
      fat: foods.reduce((sum, f) => sum + f.fat, 0),
      count: foods.length,
    };
  }

  // ==========================================
  // MODAL DE REGISTRO DE COMIDA (Nutritional Report)
  // ==========================================
  isRegisterModalOpen = signal<boolean>(false);
  targetFoodItem = signal<FoodItem | null>(null);
  selectedDishFor100 = signal<FoodItem | null>(null);
  selectedFoodItemsForLog = signal<FoodItem[]>([]);
  uploadedPhotoUrl = signal<string | null>(null);
  selectedFile = signal<File | null>(null);
  isSubmittingFood = signal<boolean>(false);
  selectedMealType = signal<MealType>('LUNCH');
  selectedAdherence = signal<'100' | 'ADAPTATION' | 'FREE' | null>(null);
  notesText = signal<string>('');
  registeredRecords = signal<Record<string, any>>({});
  registerError = signal<string | null>(null);

  // Estado de análisis por IA y cálculo manual (cuando Adherencia != 100% o no hay plan)
  catalogIngredients = this.intakeService.availableIngredients;
  catalogIngredientsSearchable = computed(() =>
    this.catalogIngredients().map((ing) => ({
      ...ing,
      _search: normalizeSearchText(ing.name),
    }))
  );
  onCatalogIngredientFilter(event: Event, filterFn?: (e?: any) => void): void {
    const raw = (event.target as HTMLInputElement)?.value || '';
    if (filterFn) {
      filterFn({ target: { value: normalizeSearchText(raw) } });
    }
  }
  showPlannedFoodsOverlay = signal<boolean>(false);
  customCalcMode = signal<'AI' | 'INGREDIENTS'>('AI');
  showManualIngredientsOverlay = signal<boolean>(false);
  selectedCatalogIngredientId = signal<string | null>(null);
  manualIngredientRows = signal<ManualIngredientRow[]>([]);
  isAnalyzingPhoto = signal<boolean>(false);
  photoAnalysisError = signal<string | null>(null);
  photoEstimationResult = signal<FoodPhotoEstimationResult | null>(null);
  resolvedCustomNutrition = signal<ResolvedCustomNutrition | null>(null);
  private photoAnalysisSub: Subscription | null = null;
  private lastAnalyzedSignature: string | null = null;

  requiresCustomNutrition = computed(() => {
    const adh = this.selectedAdherence();
    if (adh === 'ADAPTATION' || adh === 'FREE') {
      return true;
    }
    return this.getFoodsForMeal(this.selectedMealType()).length === 0;
  });

  // Totales acumulados de los alimentos seleccionados para el registro actual
  selectedFoodsTotals = computed(() => {
    const items = this.selectedFoodItemsForLog();
    return {
      kcal: items.reduce((sum, f) => sum + f.kcal, 0),
      protein: items.reduce((sum, f) => sum + f.protein, 0),
      carbs: items.reduce((sum, f) => sum + f.carbs, 0),
      fat: items.reduce((sum, f) => sum + f.fat, 0),
      count: items.length,
    };
  });

  // Conteo de alimentos no registrados para un tipo de comida
  getUnloggedCountForMeal(type: MealType): number {
    return this.getFoodsForMeal(type).filter((f) => !f.isLogged).length;
  }

  getLoggedCountForMeal(type: MealType): number {
    return this.getFoodsForMeal(type).filter((f) => f.isLogged).length;
  }

  getLoggedFoodsForMeal(type: MealType): FoodItem[] {
    return this.getFoodsForMeal(type).filter((f) => f.isLogged);
  }

  getExistingPhotoForMeal(mealType: MealType): string | null {
    const mealFoods = this.getFoodsForMeal(mealType);
    for (const f of mealFoods) {
      const rec = this.registeredRecords()[f.id];
      if (rec?.foto_url && typeof rec.foto_url === 'string' && rec.foto_url.trim().length > 0) {
        return rec.foto_url.trim();
      }
    }
    return null;
  }

  existingMealPhotoUrl = signal<string | null>(null);

  useExistingMealPhoto() {
    const photo = this.existingMealPhotoUrl();
    if (photo) {
      this.uploadedPhotoUrl.set(photo);
      this.selectedFile.set(null);
      this.lastAnalyzedSignature = null;
    }
  }

  isFoodSelectedForLog(foodId: string): boolean {
    return this.selectedFoodItemsForLog().some((f) => f.id === foodId);
  }

  toggleFoodSelectionForLog(food: FoodItem) {
    this.selectedFoodItemsForLog.update((items) => {
      const exists = items.some((f) => f.id === food.id);
      if (exists) {
        return items.filter((f) => f.id !== food.id);
      } else {
        return [...items, food];
      }
    });
    if (this.selectedAdherence() === '100') {
      this.syncNotesWithSelectedFoods();
      this.syncPlanIngredientsToManual();
    }
  }

  selectAllFoodsForCurrentMeal() {
    const foods = this.getFoodsForMeal(this.selectedMealType());
    this.selectedFoodItemsForLog.set([...foods]);
    if (this.selectedAdherence() === '100') {
      this.syncNotesWithSelectedFoods();
      this.syncPlanIngredientsToManual();
    }
  }

  deselectAllFoodsForCurrentMeal() {
    this.selectedFoodItemsForLog.set([]);
    if (this.selectedAdherence() === '100') {
      this.notesText.set('');
      this.manualIngredientRows.set([]);
      this.planIngredientsCustomized.set(false);
    }
  }

  selectMealTypeInModal(type: MealType) {
    this.selectedMealType.set(type);
    if (this.selectedAdherence() === 'FREE' || this.selectedAdherence() === 'ADAPTATION') {
      this.selectedFoodItemsForLog.set([]);
      return;
    }
    const unloggedFoods = this.getFoodsForMeal(type).filter((f) => !f.isLogged);
    const foodsToSelect = unloggedFoods.length > 0 ? unloggedFoods : this.getFoodsForMeal(type);
    this.selectedFoodItemsForLog.set(foodsToSelect);
    this.syncNotesWithSelectedFoods();
    this.syncPlanIngredientsToManual();
  }

  private syncNotesWithSelectedFoods() {
    const items = this.selectedFoodItemsForLog();
    if (items.length > 0) {
      this.notesText.set(items.map((f) => `${f.name} (${this.formatQuantity(f.portion, f.unit)})`).join(', '));
    } else {
      this.notesText.set('');
    }
  }

  // ==========================================
  // MODAL DE HISTORIA COMPARTIBLE (Awakin Food Story)
  // ==========================================
  isStoryModalOpen = signal<boolean>(false);
  storyData = signal<StoryShareData | null>(null);
  showIngredientsInCard = signal<boolean>(false);
  cardScale = signal<number>(1);
  isGeneratingStory = signal<boolean>(false);
  storyShareSuccess = signal<string | null>(null);

  // Modal para compartir en Awakin Feed
  isShareFeedModalOpen = signal<boolean>(false);
  feedPostCaption = signal<string>('');
  feedPostPreviewBlob = signal<Blob | null>(null);
  feedPostPreviewUrl = signal<string | null>(null);
  isPublishingFeed = signal<boolean>(false);
  feedPostError = signal<string | null>(null);
  kinLogoDataUrl = signal<string | null>(null);

  availableDishesForSelectedDay = computed<FoodItem[]>(() => {
    return this.foodItems().filter((f) => !f.id.startsWith('mock_') && !f.id.startsWith('custom_'));
  });

  // Opciones de tipo de comida para el formulario (Desayuno, Merienda AM, Almuerzo, Merienda PM, Cena, Bebida)
  modalMealOptions: { type: MealType; label: string; icon: string }[] = [
    { type: 'BREAKFAST', label: 'Desayuno', icon: 'pi pi-sun' },
    { type: 'SNACK_AM', label: 'Merienda AM', icon: 'pi pi-apple' },
    { type: 'LUNCH', label: 'Almuerzo', icon: 'pi pi-compass' },
    { type: 'SNACK_PM', label: 'Merienda PM', icon: 'pi pi-apple' },
    { type: 'DINNER', label: 'Cena', icon: 'pi pi-moon' },
    { type: 'DRINK', label: 'Bebida', icon: 'pi pi-filter' },
  ];

  selectedMealLabel = computed(
    () => this.modalMealOptions.find((o) => o.type === this.selectedMealType())?.label || 'Comida'
  );

  // Opciones de evaluación de adherencia
  adherenceOptions = [
    {
      id: '100' as const,
      title: 'Sí, 100% en el plan',
      desc: 'Ingredientes y porciones exactas',
      pts: 10,
    },
    {
      id: 'ADAPTATION' as const,
      title: 'Adaptación de macros',
      desc: 'Sustituciones equivalentes que cuadran',
      pts: 5,
    },
    {
      id: 'FREE' as const,
      title: 'Comida libre / Fuera de plan',
      desc: 'No se ajusta a los requerimientos',
      pts: 2,
    },
  ];

  // Validación: foto obligatoria, tipo de comida obligatorio, evaluación de adherencia obligatoria.
  // Solo si es 100% en el plan y hay alimentos planificados para esa comida, debe haber al menos 1 seleccionado.
  // En Adaptación se permite deseleccionar todos los ingredientes/recetas del plan.
  // Si la adherencia no es 100% (o no hay plan), requiere estimación IA o ingreso manual válido (Vía A / Vía B).
  isRegisterFormValid = computed(() => {
    if (!this.uploadedPhotoUrl() || !this.selectedMealType() || !this.selectedAdherence()) {
      return false;
    }
    const adh = this.selectedAdherence();
    const mealFoods = this.getFoodsForMeal(this.selectedMealType());
    if (adh === '100' && mealFoods.length > 0 && this.selectedFoodItemsForLog().length === 0) {
      return false;
    }
    if (this.requiresCustomNutrition() && this.customCalcMode() === 'INGREDIENTS') {
      return this.manualIngredientsTotals().hasValidItems;
    }
    return true;
  });

  manualIngredientDetails = computed(() => {
    return this.manualIngredientRows().map((row) => {
      const optimizerIng = this.toOptimizerIngredient(row.ingredient);
      const qty = Math.max(0, Number(row.quantity) || 0);
      const grams = getGramsForQuantity(optimizerIng, qty, row.mode);
      const macros = calculateIngredientMacros(optimizerIng, qty, row.mode);
      const unitLabel = this.getManualRowUnitLabel(row);
      const kcal =
        macros.calories > 0
          ? Math.round(macros.calories)
          : Math.round(macros.protein * 4 + macros.carbs * 4 + macros.fat * 9);

      const isSyntheticId = row.ingredient.id.startsWith('plan_');
      const formatted: FormattedRecordIngredient = {
        ingredient_id: isSyntheticId ? null : row.ingredient.id,
        nombre: row.ingredient.name,
        cantidad_display: formatQuantity(qty, unitLabel, row.mode),
        cantidad_original: Math.round(qty * 100) / 100,
        unidad_original: unitLabel,
        modo: row.mode,
        cantidad_g: Math.round(grams * 10) / 10,
        kcals: kcal,
        proteinas_g: Math.round(macros.protein * 10) / 10,
        carbohidratos_g: Math.round(macros.carbs * 10) / 10,
        grasas_g: Math.round(macros.fat * 10) / 10,
      };

      return {
        row,
        kcal,
        protein: Math.round(macros.protein * 10) / 10,
        carbs: Math.round(macros.carbs * 10) / 10,
        fat: Math.round(macros.fat * 10) / 10,
        grams: Math.round(grams * 10) / 10,
        formatted,
      };
    });
  });

  manualIngredientsTotals = computed(() => {
    const details = this.manualIngredientDetails();
    const p = details.reduce((acc, d) => acc + d.protein, 0);
    const c = details.reduce((acc, d) => acc + d.carbs, 0);
    const f = details.reduce((acc, d) => acc + d.fat, 0);
    const kcal = details.reduce((acc, d) => acc + d.kcal, 0);
    return {
      kcal: Math.round(kcal),
      protein: Math.round(p * 10) / 10,
      carbs: Math.round(c * 10) / 10,
      fat: Math.round(f * 10) / 10,
      count: details.length,
      hasValidItems: details.some((d) => d.row.quantity > 0),
    };
  });

  planIngredientsCustomized = signal<boolean>(false);
  sendToWhatsappGroup = signal<boolean>(true);
  aiEstimationLoadedForReview = signal<boolean>(false);
  openFoodMenuId = signal<string | null>(null);
  isCopyFromLoggedMode = signal<boolean>(false);
  registerTargetDate = signal<string>('');

  readonly allowedRegisterDateOptions = computed<Array<{ value: string; label: string }>>(() => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const months = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
    const opts: Array<{ value: string; label: string }> = [];
    for (let i = 0; i <= 7; i++) {
      const d = new Date(today);
      d.setDate(today.getDate() - i);
      const ymd = this.formatDateYMD(d);
      const shortDate = `${d.getDate()} ${months[d.getMonth()]}`;
      const label = i === 0 ? `Hoy (${shortDate})` : i === 1 ? `Ayer (${shortDate})` : shortDate;
      opts.push({ value: ymd, label });
    }
    return opts;
  });

  toggleFoodMenu(foodId: string, event: Event): void {
    event.stopPropagation();
    this.openFoodMenuId.update((curr) => (curr === foodId ? null : foodId));
  }

  openCopyFoodToRegisterModal(food: FoodItem, event?: Event): void {
    event?.stopPropagation();
    this.openFoodMenuId.set(null);

    const rec = this.registeredRecords()[food.id];
    const catalog = this.catalogIngredients();
    const savedIngs = Array.isArray(rec?.ingredientes) ? rec.ingredientes : [];
    const copiedRows: ManualIngredientRow[] = [];

    for (let i = 0; i < savedIngs.length; i++) {
      const si = savedIngs[i];
      const name = String(si?.nombre || si?.name || '').trim();
      if (!name) continue;
      const matched = catalog.find(
        (c) => (si.ingredient_id && c.id === si.ingredient_id) || c.name.toLowerCase() === name.toLowerCase()
      );
      const qtyOrig = Number(si.cantidad_original ?? si.cantidad_g ?? 100) || 1;
      const gramsSaved = Number(si.cantidad_g ?? 100) || 100;
      const unitOrig = String(si.unidad_original || 'g');
      const mode: 'g' | 'portions' = si.modo === 'portions' ? 'portions' : 'g';

      const ingObj: CatalogIngredient = matched || {
        id: `saved_${i}_${Date.now()}`,
        name,
        unit: unitOrig,
        serving_size: mode === 'g' ? gramsSaved : 1,
        calories: Number(si.kcals || 0),
        protein: Number(si.proteinas_g || 0),
        carbs: Number(si.carbohidratos_g || 0),
        fats: Number(si.grasas_g || 0),
        unit_weight_grams: mode === 'portions' && qtyOrig > 0 ? Math.round((gramsSaved / qtyOrig) * 10) / 10 : gramsSaved,
      };

      copiedRows.push({
        rowId: `copy_${Date.now()}_${i}`,
        ingredientId: ingObj.id,
        ingredient: ingObj,
        quantity: qtyOrig,
        mode,
      });
    }

    if (copiedRows.length === 0 && food.dishItem?.ingredients?.length) {
      const activeDish =
        food.dishItem.isOptimizerActive && food.dishItem.optimizerTargets
          ? applyOptimizationToDish(food.dishItem)
          : food.dishItem;
      (activeDish.ingredients || []).forEach((di: any, idx: number) => {
        const raw = di.rawIngredientObj || {};
        const ingId = String(di.ingredient_id || raw.id || di.id || '');
        const matched = catalog.find(
          (c) => (ingId && c.id === ingId) || c.name.toLowerCase() === String(di.name || '').toLowerCase()
        );
        const ingObj: CatalogIngredient = matched || {
          id: ingId || `copy_dish_${idx}_${Date.now()}`,
          name: di.name || raw.name || 'Ingrediente',
          unit: di.unit || raw.unit || 'g',
          serving_size: Number(di.serving_size ?? raw.serving_size ?? 100),
          calories: Number(di.calories ?? raw.calories ?? 0),
          protein: Number(di.protein ?? raw.protein ?? 0),
          carbs: Number(di.carbs ?? raw.carbs ?? 0),
          fats: Number(di.fats ?? raw.fats ?? 0),
          unit_weight_grams: di.unit_weight_grams ?? raw.unit_weight_grams,
        };
        const mode: 'g' | 'portions' =
          di.mode === 'portions' || !this.isGramOrMlUnit(ingObj.unit) ? 'portions' : 'g';
        copiedRows.push({
          rowId: `copy_dish_${Date.now()}_${idx}`,
          ingredientId: ingObj.id,
          ingredient: ingObj,
          quantity: Number(di.quantity) || (mode === 'g' ? 100 : 1),
          mode,
        });
      });
    }

    if (copiedRows.length === 0) {
      const fallbackIng: CatalogIngredient = {
        id: `copy_food_${Date.now()}`,
        name: rec?.plato_estimado || food.name || 'Plato copiado',
        unit: 'porción',
        serving_size: 1,
        calories: Math.round(Number(rec?.calorias ?? food.kcal) || 0),
        protein: Math.round((Number(rec?.proteinas ?? food.protein) || 0) * 10) / 10,
        carbs: Math.round((Number(rec?.carbohidratos ?? food.carbs) || 0) * 10) / 10,
        fats: Math.round((Number(rec?.grasas ?? food.fat) || 0) * 10) / 10,
        unit_weight_grams: 100,
      };
      copiedRows.push({
        rowId: `copy_food_${Date.now()}_0`,
        ingredientId: fallbackIng.id,
        ingredient: fallbackIng,
        quantity: 1,
        mode: 'portions',
      });
    }

    const mealType = (rec?.tipo_comida?.toUpperCase() as MealType) || food.mealType || 'LUNCH';
    const dishName = String(rec?.plato_estimado || food.name || '').trim();

    this.registerError.set(null);
    this.resetPhotoEstimationState();
    this.isCopyFromLoggedMode.set(true);
    this.registerTargetDate.set(this.formatDateYMD(new Date()));
    this.selectedMealType.set(mealType);
    this.selectedAdherence.set('FREE');
    this.customCalcMode.set('INGREDIENTS');
    this.selectedFoodItemsForLog.set([]);
    this.targetFoodItem.set(null);
    this.selectedDishFor100.set(null);
    this.notesText.set(dishName);
    this.manualIngredientRows.set(copiedRows);
    this.selectedCatalogIngredientId.set(null);
    this.planIngredientsCustomized.set(false);
    this.aiEstimationLoadedForReview.set(false);
    this.sendToWhatsappGroup.set(true);
    this.existingMealPhotoUrl.set(null);
    this.uploadedPhotoUrl.set(null);
    this.selectedFile.set(null);
    this.showPlannedFoodsOverlay.set(false);
    this.showManualIngredientsOverlay.set(false);
    this.isRegisterModalOpen.set(true);
  }

  private mapRecipeBookMealType(rawMealType?: string | null): MealType {
    const key = String(rawMealType || '').toUpperCase().trim();
    const map: Record<string, MealType> = {
      DESAYUNO: 'BREAKFAST',
      BREAKFAST: 'BREAKFAST',
      MERIENDA_AM: 'SNACK_AM',
      SNACK_AM: 'SNACK_AM',
      ALMUERZO: 'LUNCH',
      LUNCH: 'LUNCH',
      MERIENDA_PM: 'SNACK_PM',
      SNACK_PM: 'SNACK_PM',
      CENA: 'DINNER',
      DINNER: 'DINNER',
      EXTRA: 'SNACK_EXTRA',
      SNACK_EXTRA: 'SNACK_EXTRA',
      SNACK: 'SNACK_EXTRA',
      BEBIDA: 'DRINK',
      DRINK: 'DRINK',
    };
    return map[key] || 'LUNCH';
  }

  openShoppingListFromRecipeBook(dish: DishItem): void {
    this.isRecipeBooksModalOpen.set(false);
    // El plato del recetario ya viene optimizado; desactivamos el flag para evitar doble optimización
    this.openShoppingListModal({
      ...dish,
      isOptimizerActive: false,
    });
  }

  openMealPrepFromPlan(source: MealPrepSource): void {
    this.mealPrepSource.set(source);
    this.isMealPrepModalOpen.set(true);
  }

  openMealPrepFromRecipeBook(dish: DishItem): void {
    this.isRecipeBooksModalOpen.set(false);
    const ingredients: MealPrepBaseIngredient[] = (dish.ingredients || []).map((di: any) => {
      const qty = Number(di.quantity || 0);
      const mode: 'g' | 'portions' = di.mode === 'portions' ? 'portions' : 'g';
      const grams = getGramsForQuantity(
        {
          id: di.ingredient_id || di.id || '',
          name: di.name || 'Ingrediente',
          protein: Number(di.protein || 0),
          carbs: Number(di.carbs || 0),
          fats: Number(di.fats || 0),
          calories: Number(di.calories || 0),
          unit: di.unit || 'g',
          serving_size: Number(di.serving_size || 100),
          unit_weight_grams: di.unit_weight_grams != null ? Number(di.unit_weight_grams) : undefined,
        },
        qty,
        mode
      );
      return {
        name: di.name || 'Ingrediente',
        gramsPerDay: Math.max(0, grams),
        quantityPerDay: qty,
        unit: di.unit || 'g',
        mode,
        unitWeightGrams: di.unit_weight_grams != null ? Number(di.unit_weight_grams) : undefined,
        sourceRecipe: dish.name || 'Receta',
      };
    });

    const dishAny: any = dish;
    const dishPhoto = dish.coverImageUrl || dishAny.cover_image_url || dishAny.image_url || '';
    this.mealPrepSource.set({
      title: dish.name || 'Receta',
      subtitle: 'Desde Mis Recetarios (porciones ajustadas a tus macros)',
      kcalPerDay: Math.round(Number(dishAny.total_calories ?? dishAny.calories ?? 0)),
      proteinPerDay: Math.round(Number(dishAny.total_protein ?? dishAny.protein ?? 0)),
      carbsPerDay: Math.round(Number(dishAny.total_carbs ?? dishAny.carbs ?? 0)),
      fatPerDay: Math.round(Number(dishAny.total_fats ?? dishAny.fats ?? 0)),
      ingredients,
      instructions: Array.isArray(dish.instructions) ? dish.instructions : [],
      photoItems: dishPhoto ? [{ url: dishPhoto, label: dish.name || 'Receta' }] : [],
    });
    this.isMealPrepModalOpen.set(true);
  }

  openMealPrepForDayMeal(mealType: MealType): void {
    const foods = this.getFoodsForMeal(mealType);
    if (!foods || foods.length === 0) return;

    const ingredients: MealPrepBaseIngredient[] = [];
    const instructions: string[] = [];
    const photoItems: Array<{ url: string; label?: string }> = [];
    const seenPhotos = new Set<string>();
    let kcal = 0;
    let protein = 0;
    let carbs = 0;
    let fat = 0;

    for (const food of foods) {
      kcal += Number(food.kcal || 0);
      protein += Number(food.protein || 0);
      carbs += Number(food.carbs || 0);
      fat += Number(food.fat || 0);

      const fAny: any = food;
      const photoUrl =
        food.dishItem?.coverImageUrl ||
        fAny.coverImageUrl ||
        fAny.imageUrl ||
        fAny.image_url ||
        '';
      if (photoUrl && !seenPhotos.has(photoUrl)) {
        seenPhotos.add(photoUrl);
        photoItems.push({ url: photoUrl, label: food.name });
      }

      if (food.dishItem && food.dishItem.ingredients && food.dishItem.ingredients.length > 0) {
        const resolvedDish =
          food.dishItem.isOptimizerActive && food.dishItem.optimizerTargets
            ? applyOptimizationToDish(food.dishItem)
            : food.dishItem;

        for (const di of resolvedDish.ingredients || []) {
          const raw = di.rawIngredientObj || {};
          const qty = Number(di.quantity || 0);
          const mode: 'g' | 'portions' = di.mode === 'portions' ? 'portions' : 'g';
          const grams = getGramsForQuantity(
            {
              id: di.ingredient_id || di.id || '',
              name: di.name || raw.name || 'Ingrediente',
              protein: Number(di.protein ?? raw.protein ?? 0),
              carbs: Number(di.carbs ?? raw.carbs ?? 0),
              fats: Number(di.fats ?? raw.fats ?? 0),
              calories: Number(di.calories ?? raw.calories ?? 0),
              unit: di.unit || raw.unit || 'g',
              serving_size: Number(di.serving_size ?? raw.serving_size ?? 100),
              unit_weight_grams: (di.unit_weight_grams ?? raw.unit_weight_grams) != null
                ? Number(di.unit_weight_grams ?? raw.unit_weight_grams)
                : undefined,
            },
            qty,
            mode
          );
          ingredients.push({
            name: di.name || raw.name || 'Ingrediente',
            gramsPerDay: Math.max(0, grams),
            quantityPerDay: qty,
            unit: di.unit || raw.unit || 'g',
            mode,
            sourceRecipe: resolvedDish.name || food.name,
            sourceMealType: MEAL_DEFINITIONS[mealType]?.title || mealType,
          });
        }
        if (Array.isArray(resolvedDish.instructions)) {
          instructions.push(...resolvedDish.instructions);
        }
      } else {
        const cleanUnit = (food.unit || 'g').toLowerCase().trim();
        const isGram = cleanUnit === 'g' || cleanUnit === 'gramos' || cleanUnit === 'ml' || cleanUnit === 'mililitros';
        ingredients.push({
          name: food.name,
          gramsPerDay: isGram ? Number(food.portion || 0) : Number(food.portion || 1) * 100,
          quantityPerDay: Number(food.portion || 1),
          unit: food.unit || 'porción',
          mode: isGram ? 'g' : 'portions',
          sourceRecipe: food.name,
          sourceMealType: MEAL_DEFINITIONS[mealType]?.title || mealType,
        });
      }
    }

    const mealTitle = MEAL_DEFINITIONS[mealType]?.title || mealType;
    this.mealPrepSource.set({
      title: `${mealTitle} del Plan`,
      subtitle: foods.map((f) => f.name).slice(0, 2).join(' + '),
      kcalPerDay: Math.round(kcal),
      proteinPerDay: Math.round(protein),
      carbsPerDay: Math.round(carbs),
      fatPerDay: Math.round(fat),
      ingredients,
      instructions,
      photoItems,
    });
    this.isMealPrepModalOpen.set(true);
  }

  openRegisterMealFromRecipeBook(dish: DishItem): void {
    this.isRecipeBooksModalOpen.set(false);

    const catalog = this.catalogIngredients();
    const copiedRows: ManualIngredientRow[] = (dish.ingredients || []).map((di: any, idx: number) => {
      const ingId = String(di.ingredient_id || di.id || '');
      const matched = catalog.find(
        (c) => (ingId && c.id === ingId) || c.name.toLowerCase() === String(di.name || '').toLowerCase()
      );
      const ingObj: CatalogIngredient = matched || {
        id: ingId || `book_dish_${idx}_${Date.now()}`,
        name: di.name || 'Ingrediente',
        unit: di.unit || 'g',
        serving_size: Number(di.serving_size ?? 100),
        calories: Number(di.calories ?? 0),
        protein: Number(di.protein ?? 0),
        carbs: Number(di.carbs ?? 0),
        fats: Number(di.fats ?? 0),
        unit_weight_grams: di.unit_weight_grams != null ? Number(di.unit_weight_grams) : undefined,
      };
      const mode: 'g' | 'portions' =
        di.mode === 'portions' ? 'portions' : 'g';

      return {
        rowId: `book_ing_${Date.now()}_${idx}`,
        ingredientId: ingObj.id,
        ingredient: ingObj,
        quantity: Number(di.quantity) || (mode === 'g' ? 100 : 1),
        mode,
      };
    });

    if (copiedRows.length === 0) {
      const fallbackIng: CatalogIngredient = {
        id: `book_dish_fallback_${Date.now()}`,
        name: dish.name || 'Receta de recetario',
        unit: 'porción',
        serving_size: 1,
        calories: Math.round(Number(dish.totalCalories) || 0),
        protein: Math.round((Number(dish.totalProtein) || 0) * 10) / 10,
        carbs: Math.round((Number(dish.totalCarbs) || 0) * 10) / 10,
        fats: Math.round((Number(dish.totalFats) || 0) * 10) / 10,
        unit_weight_grams: 100,
      };
      copiedRows.push({
        rowId: `book_ing_${Date.now()}_0`,
        ingredientId: fallbackIng.id,
        ingredient: fallbackIng,
        quantity: 1,
        mode: 'portions',
      });
    }

    const mealType = this.mapRecipeBookMealType(dish.mealType);

    this.registerError.set(null);
    this.resetPhotoEstimationState();
    this.isCopyFromLoggedMode.set(true);
    this.registerTargetDate.set(this.formatDateYMD(new Date()));
    this.selectedMealType.set(mealType);
    this.selectedAdherence.set('FREE');
    this.customCalcMode.set('INGREDIENTS');
    this.selectedFoodItemsForLog.set([]);
    this.targetFoodItem.set(null);
    this.selectedDishFor100.set(null);
    this.notesText.set(String(dish.name || '').trim());
    this.manualIngredientRows.set(copiedRows);
    this.selectedCatalogIngredientId.set(null);
    this.planIngredientsCustomized.set(false);
    this.aiEstimationLoadedForReview.set(false);
    this.sendToWhatsappGroup.set(true);
    this.existingMealPhotoUrl.set(null);
    this.uploadedPhotoUrl.set(null);
    this.selectedFile.set(null);
    this.showPlannedFoodsOverlay.set(false);
    this.showManualIngredientsOverlay.set(false);
    this.isRegisterModalOpen.set(true);
  }

  openRegisterMealFromPlan(payload: { mealType: string; dishes: DishItem[]; looseIngredients: any[] }): void {
    this.isMatrixOpen.set(false);

    const catalog = this.catalogIngredients();
    const copiedRows: ManualIngredientRow[] = [];
    const titleParts: string[] = [];

    const pushIngredient = (di: any, idx: number, prefix: string) => {
      const ingId = String(di.ingredient_id || di.ingredientId || di.id || '');
      const matched = catalog.find(
        (c) => (ingId && c.id === ingId) || c.name.toLowerCase() === String(di.name || '').toLowerCase()
      );
      const ingObj: CatalogIngredient = matched || {
        id: ingId || `${prefix}_${idx}_${Date.now()}`,
        name: di.name || 'Ingrediente',
        unit: di.unit || 'g',
        serving_size: Number(di.serving_size ?? 100),
        calories: Number(di.calories ?? 0),
        protein: Number(di.protein ?? 0),
        carbs: Number(di.carbs ?? 0),
        fats: Number(di.fats ?? 0),
        unit_weight_grams: di.unit_weight_grams != null ? Number(di.unit_weight_grams) : undefined,
      };
      const mode: 'g' | 'portions' = di.mode === 'portions' ? 'portions' : 'g';
      copiedRows.push({
        rowId: `${prefix}_ing_${Date.now()}_${copiedRows.length}`,
        ingredientId: ingObj.id,
        ingredient: ingObj,
        quantity: Number(di.quantity) || (mode === 'g' ? 100 : 1),
        mode,
      });
    };

    (payload.dishes || []).forEach((dish, dIdx) => {
      if (dish.name) titleParts.push(dish.name);
      const ings = dish.ingredients || [];
      if (ings.length > 0) {
        ings.forEach((di: any, iIdx: number) => pushIngredient(di, iIdx, `plan_d${dIdx}`));
      } else {
        const fallbackIng: CatalogIngredient = {
          id: `plan_dish_fallback_${dIdx}_${Date.now()}`,
          name: dish.name || 'Platillo del plan',
          unit: 'porción',
          serving_size: 1,
          calories: Math.round(Number(dish.totalCalories) || 0),
          protein: Math.round((Number(dish.totalProtein) || 0) * 10) / 10,
          carbs: Math.round((Number(dish.totalCarbs) || 0) * 10) / 10,
          fats: Math.round((Number(dish.totalFats) || 0) * 10) / 10,
          unit_weight_grams: 100,
        };
        copiedRows.push({
          rowId: `plan_ing_${Date.now()}_${copiedRows.length}`,
          ingredientId: fallbackIng.id,
          ingredient: fallbackIng,
          quantity: 1,
          mode: 'portions',
        });
      }
    });

    (payload.looseIngredients || []).forEach((li: any, lIdx: number) => {
      if (li.name && payload.dishes.length === 0) titleParts.push(li.name);
      pushIngredient(li, lIdx, 'plan_loose');
    });

    const mealType = this.mapRecipeBookMealType(payload.mealType);

    this.registerError.set(null);
    this.resetPhotoEstimationState();
    this.isCopyFromLoggedMode.set(true);
    this.registerTargetDate.set(this.formatDateYMD(this.selectedDate() || new Date()));
    this.selectedMealType.set(mealType);
    this.selectedAdherence.set('FREE');
    this.customCalcMode.set('INGREDIENTS');
    this.selectedFoodItemsForLog.set([]);
    this.targetFoodItem.set(null);
    this.selectedDishFor100.set(null);
    this.notesText.set(titleParts.join(' + ').trim());
    this.manualIngredientRows.set(copiedRows);
    this.selectedCatalogIngredientId.set(null);
    this.planIngredientsCustomized.set(false);
    this.aiEstimationLoadedForReview.set(false);
    this.sendToWhatsappGroup.set(true);
    this.existingMealPhotoUrl.set(null);
    this.uploadedPhotoUrl.set(null);
    this.selectedFile.set(null);
    this.showPlannedFoodsOverlay.set(false);
    this.showManualIngredientsOverlay.set(false);
    this.isRegisterModalOpen.set(true);
  }

  openPlanIngredientsEditor() {
    this.showPlannedFoodsOverlay.set(false);
    if (this.manualIngredientRows().length === 0 && this.selectedFoodItemsForLog().length > 0) {
      this.syncPlanIngredientsToManual();
    }
    this.showManualIngredientsOverlay.set(!this.showManualIngredientsOverlay());
  }

  syncPlanIngredientsToManual() {
    this.planIngredientsCustomized.set(false);
    if (this.selectedFoodItemsForLog().length === 0) {
      this.manualIngredientRows.set([]);
      return;
    }
    this.loadManualIngredientsFromPlan();
  }

  selectCustomCalcMode(mode: 'AI' | 'INGREDIENTS') {
    this.customCalcMode.set(mode);
    if (mode === 'INGREDIENTS') {
      this.showPlannedFoodsOverlay.set(false);
      this.showManualIngredientsOverlay.set(true);
    } else {
      this.showManualIngredientsOverlay.set(false);
    }
  }

  onManualCatalogIngredientSelected(ingredientId: string | null) {
    if (!ingredientId) return;
    const found = this.catalogIngredients().find((ing) => ing.id === ingredientId);
    if (!found) return;

    const isGramUnit = this.isGramOrMlUnit(found.unit);
    const defaultQty = isGramUnit ? Math.max(10, Math.round(found.serving_size || 100)) : 1;
    const defaultMode: 'g' | 'portions' = isGramUnit ? 'g' : 'portions';

    const newRow: ManualIngredientRow = {
      rowId: `mrow_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      ingredientId: found.id,
      ingredient: found,
      quantity: defaultQty,
      mode: defaultMode,
    };
    this.manualIngredientRows.update((rows) => [...rows, newRow]);
    this.selectedCatalogIngredientId.set(null);
    if (this.selectedAdherence() === '100') this.planIngredientsCustomized.set(true);
  }

  updateManualRowQuantity(rowId: string, rawVal: number | string | null) {
    const parsed = rawVal === null || rawVal === '' ? 0 : Math.max(0, Number(rawVal) || 0);
    this.manualIngredientRows.update((rows) =>
      rows.map((r) => (r.rowId === rowId ? { ...r, quantity: parsed } : r))
    );
    if (this.selectedAdherence() === '100') this.planIngredientsCustomized.set(true);
  }

  updateManualRowMode(rowId: string, newMode: 'g' | 'portions') {
    this.manualIngredientRows.update((rows) =>
      rows.map((r) => {
        if (r.rowId !== rowId || r.mode === newMode) return r;
        const optIng = this.toOptimizerIngredient(r.ingredient);
        if (newMode === 'portions') {
          const gramsNow = getGramsForQuantity(optIng, r.quantity, r.mode);
          const gramsPerPortion = getGramsForQuantity(optIng, 1, 'portions') || 100;
          const nextPortions = Math.max(0.25, Math.round((gramsNow / gramsPerPortion) * 4) / 4);
          return { ...r, mode: 'portions', quantity: nextPortions };
        } else {
          const gramsNow = Math.max(1, Math.round(getGramsForQuantity(optIng, r.quantity, r.mode)));
          return { ...r, mode: 'g', quantity: gramsNow };
        }
      })
    );
    if (this.selectedAdherence() === '100') this.planIngredientsCustomized.set(true);
  }

  removeManualIngredientRow(rowId: string) {
    this.manualIngredientRows.update((rows) => rows.filter((r) => r.rowId !== rowId));
    if (this.selectedAdherence() === '100') this.planIngredientsCustomized.set(true);
  }

  loadManualIngredientsFromPlan() {
    const foods = this.selectedFoodItemsForLog().length > 0
      ? this.selectedFoodItemsForLog()
      : this.getFoodsForMeal(this.selectedMealType());
    if (foods.length === 0) return;

    const catalog = this.catalogIngredients();
    const newRows: ManualIngredientRow[] = [];

    for (const food of foods) {
      if (food.dishItem && food.dishItem.ingredients && food.dishItem.ingredients.length > 0) {
        const activeDish =
          food.dishItem.isOptimizerActive && food.dishItem.optimizerTargets
            ? applyOptimizationToDish(food.dishItem)
            : food.dishItem;

        for (const di of activeDish.ingredients || []) {
          const raw = di.rawIngredientObj || {};
          const ingId = String(di.ingredient_id || raw.id || di.id || '');
          const matched = catalog.find(
            (c) => c.id === ingId || c.name.toLowerCase() === (di.name || '').toLowerCase()
          );

          const ingObj: CatalogIngredient = matched || {
            id: ingId || `plan_${di.name}`,
            name: di.name || raw.name || 'Ingrediente',
            unit: di.unit || raw.unit || 'g',
            serving_size: Number(di.serving_size ?? raw.serving_size ?? 100),
            calories: Number(di.calories ?? raw.calories ?? 0),
            protein: Number(di.protein ?? raw.protein ?? 0),
            carbs: Number(di.carbs ?? raw.carbs ?? 0),
            fats: Number(di.fats ?? raw.fats ?? 0),
            unit_weight_grams: di.unit_weight_grams ?? raw.unit_weight_grams,
          };

          const mode: 'g' | 'portions' =
            di.mode === 'portions' || !this.isGramOrMlUnit(ingObj.unit) ? 'portions' : 'g';

          newRows.push({
            rowId: `plan_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
            ingredientId: ingObj.id,
            ingredient: ingObj,
            quantity: Number(di.quantity) || (mode === 'g' ? 100 : 1),
            mode,
          });
        }
      } else {
        const matched = catalog.find((c) => c.name.toLowerCase() === food.name.toLowerCase());
        const ingObj: CatalogIngredient = matched || {
          id: `plan_${food.id}`,
          name: food.name,
          unit: food.unit || 'porción',
          serving_size: 1,
          calories: food.portion > 0 ? food.kcal / food.portion : food.kcal,
          protein: food.portion > 0 ? food.protein / food.portion : food.protein,
          carbs: food.portion > 0 ? food.carbs / food.portion : food.carbs,
          fats: food.portion > 0 ? food.fat / food.portion : food.fat,
          unit_weight_grams: 100,
        };
        const mode: 'g' | 'portions' = this.isGramOrMlUnit(food.unit) ? 'g' : 'portions';
        newRows.push({
          rowId: `plan_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          ingredientId: ingObj.id,
          ingredient: ingObj,
          quantity: Number(food.portion) || 1,
          mode,
        });
      }
    }

    if (newRows.length > 0) {
      this.manualIngredientRows.set(newRows);
      if (this.selectedAdherence() === '100') {
        this.planIngredientsCustomized.set(false);
      }
    }
  }

  /**
   * Convierte la estimación devuelta por la IA en filas editables (manualIngredientRows)
   * y precarga el nombre del platillo en notesText para que el atleta pueda editar
   * nombre, ingredientes y cantidades antes de guardar y enviar por WhatsApp.
   */
  private populateEditableIngredientsFromAiEstimation(
    estimation: FoodPhotoEstimationResult,
    mealType: MealType
  ): void {
    const dishName = (estimation.dishName || '').trim();
    if (dishName) {
      this.notesText.set(dishName);
    }

    const catalog = this.catalogIngredients();
    const rawIngs = Array.isArray(estimation.ingredients) ? estimation.ingredients : [];
    const rows: ManualIngredientRow[] = [];

    for (const ing of rawIngs) {
      const name = String(ing?.nombre || '').trim();
      if (!name) continue;
      const normName = normalizeSearchText(name);
      const matched = catalog.find((c) => normalizeSearchText(c.name) === normName);

      const grams = Math.max(1, Number(ing?.cantidad_g || ing?.cantidad_original || 100));
      const kcal = Math.max(0, Number(ing?.kcals || 0));
      const prot = Math.max(0, Number(ing?.proteinas_g || 0));
      const carbs = Math.max(0, Number(ing?.carbohidratos_g || 0));
      const fats = Math.max(0, Number(ing?.grasas_g || 0));

      const ingObj: CatalogIngredient = matched || {
        id: `ai_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        name,
        unit: 'g',
        serving_size: grams,
        calories: kcal,
        protein: prot,
        carbs: carbs,
        fats: fats,
        unit_weight_grams: grams,
      };

      const isGram = this.isGramOrMlUnit(ingObj.unit);
      const qty = isGram
        ? Math.round(grams)
        : Math.max(0.25, Number(ing?.cantidad_original || 1));

      rows.push({
        rowId: `airow_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        ingredientId: ingObj.id,
        ingredient: ingObj,
        quantity: qty,
        mode: isGram ? 'g' : 'portions',
      });
    }

    // Fallback: si la IA devolvió macros globales pero sin desglose de ingredientes
    if (rows.length === 0) {
      const fallbackName = dishName || this.mealDefinitions[mealType]?.title || 'Plato estimado';
      const fallbackIng: CatalogIngredient = {
        id: `ai_dish_${Date.now()}`,
        name: fallbackName,
        unit: 'porción',
        serving_size: 1,
        calories: Math.round(Number(estimation.kcal) || 0),
        protein: Math.round((Number(estimation.protein) || 0) * 10) / 10,
        carbs: Math.round((Number(estimation.carbs) || 0) * 10) / 10,
        fats: Math.round((Number(estimation.fat) || 0) * 10) / 10,
        unit_weight_grams: 100,
      };
      rows.push({
        rowId: `airow_${Date.now()}_0`,
        ingredientId: fallbackIng.id,
        ingredient: fallbackIng,
        quantity: 1,
        mode: 'portions',
      });
    }

    this.manualIngredientRows.set(rows);
  }

  getManualRowSummary(rowId: string) {
    const found = this.manualIngredientDetails().find((d) => d.row.rowId === rowId);
    return found || { kcal: 0, protein: 0, carbs: 0, fat: 0, grams: 0 };
  }

  hasDiscreteUnit(ing: CatalogIngredient): boolean {
    return !this.isGramOrMlUnit(ing.unit);
  }

  private isGramOrMlUnit(unit?: string | null): boolean {
    const u = (unit || '').toLowerCase().trim();
    return u === '' || u === 'g' || u === 'gr' || u === 'gramo' || u === 'gramos' || u === 'ml';
  }

  private getManualRowUnitLabel(row: ManualIngredientRow): string {
    if (row.mode === 'g') {
      return (row.ingredient.unit || '').toLowerCase().trim() === 'ml' ? 'ml' : 'g';
    }
    return this.hasDiscreteUnit(row.ingredient) ? row.ingredient.unit : 'porción';
  }

  private toOptimizerIngredient(ing: CatalogIngredient): Ingredient {
    const servingSize = Number(ing.serving_size) > 0 ? Number(ing.serving_size) : 100;
    const unitWeightGrams =
      Number(ing.unit_weight_grams) > 0
        ? Number(ing.unit_weight_grams)
        : this.isGramOrMlUnit(ing.unit)
          ? servingSize
          : 100;
    return {
      id: ing.id,
      name: ing.name,
      unit: ing.unit || 'g',
      calories: Number(ing.calories) || 0,
      protein: Number(ing.protein) || 0,
      carbs: Number(ing.carbs) || 0,
      fats: Number(ing.fats) || 0,
      serving_size: servingSize,
      unit_weight_grams: unitWeightGrams,
    };
  }

  // Modal de Edición Manual (solo para registros en Adaptación o Libre, sin recalcular con IA)
  isEditRecordModalOpen = signal<boolean>(false);
  editingFoodItem = signal<FoodItem | null>(null);
  editRecordMode = signal<'INGREDIENTS' | 'MACROS'>('INGREDIENTS');
  editDishName = signal<string>('');
  editMealType = signal<MealType>('BREAKFAST');
  readonly editMealTypeOptions: { value: MealType; label: string }[] = [
    { value: 'BREAKFAST', label: 'Desayuno' },
    { value: 'SNACK_AM', label: 'Merienda AM' },
    { value: 'LUNCH', label: 'Almuerzo' },
    { value: 'SNACK_PM', label: 'Merienda PM' },
    { value: 'DINNER', label: 'Cena' },
    { value: 'SNACK_EXTRA', label: 'Merienda Extra' },
    { value: 'DRINK', label: 'Bebidas' },
  ];
  editNotes = signal<string>('');
  editManualProtein = signal<number | null>(null);
  editManualCarbs = signal<number | null>(null);
  editManualFat = signal<number | null>(null);
  editSelectedCatalogIngredientId = signal<string | null>(null);
  editIngredientRows = signal<ManualIngredientRow[]>([]);
  isSavingEditRecord = signal<boolean>(false);
  editRecordError = signal<string | null>(null);

  canEditLoggedFood(food: FoodItem): boolean {
    return Boolean(food.isLogged && this.registeredRecords()[food.id]);
  }

  editManualKcal = computed(() => {
    const p = Math.max(0, Number(this.editManualProtein()) || 0);
    const c = Math.max(0, Number(this.editManualCarbs()) || 0);
    const f = Math.max(0, Number(this.editManualFat()) || 0);
    return Math.round(p * 4 + c * 4 + f * 9);
  });

  editIngredientDetails = computed(() => {
    return this.editIngredientRows().map((row) => {
      const optimizerIng = this.toOptimizerIngredient(row.ingredient);
      const qty = Math.max(0, Number(row.quantity) || 0);
      const grams = getGramsForQuantity(optimizerIng, qty, row.mode);
      const macros = calculateIngredientMacros(optimizerIng, qty, row.mode);
      const unitLabel = this.getManualRowUnitLabel(row);
      const kcal =
        macros.calories > 0
          ? Math.round(macros.calories)
          : Math.round(macros.protein * 4 + macros.carbs * 4 + macros.fat * 9);

      const isSyntheticId = row.ingredient.id.startsWith('plan_') || row.ingredient.id.startsWith('saved_');
      const formatted: FormattedRecordIngredient = {
        ingredient_id: isSyntheticId ? null : row.ingredient.id,
        nombre: row.ingredient.name,
        cantidad_display: formatQuantity(qty, unitLabel, row.mode),
        cantidad_original: Math.round(qty * 100) / 100,
        unidad_original: unitLabel,
        modo: row.mode,
        cantidad_g: Math.round(grams * 10) / 10,
        kcals: kcal,
        proteinas_g: Math.round(macros.protein * 10) / 10,
        carbohidratos_g: Math.round(macros.carbs * 10) / 10,
        grasas_g: Math.round(macros.fat * 10) / 10,
      };

      return {
        row,
        kcal,
        protein: Math.round(macros.protein * 10) / 10,
        carbs: Math.round(macros.carbs * 10) / 10,
        fat: Math.round(macros.fat * 10) / 10,
        grams: Math.round(grams * 10) / 10,
        formatted,
      };
    });
  });

  editIngredientsTotals = computed(() => {
    const details = this.editIngredientDetails();
    const p = details.reduce((acc, d) => acc + d.protein, 0);
    const c = details.reduce((acc, d) => acc + d.carbs, 0);
    const f = details.reduce((acc, d) => acc + d.fat, 0);
    const kcal = details.reduce((acc, d) => acc + d.kcal, 0);
    return {
      kcal: Math.round(kcal),
      protein: Math.round(p * 10) / 10,
      carbs: Math.round(c * 10) / 10,
      fat: Math.round(f * 10) / 10,
      count: details.length,
      hasValidItems: details.some((d) => d.row.quantity > 0),
    };
  });

  isEditRecordValid = computed(() => {
    if (this.editRecordMode() === 'INGREDIENTS') {
      return this.editIngredientsTotals().hasValidItems;
    }
    const p = Number(this.editManualProtein()) || 0;
    const c = Number(this.editManualCarbs()) || 0;
    const f = Number(this.editManualFat()) || 0;
    return p >= 0 && c >= 0 && f >= 0 && p + c + f > 0;
  });

  openEditFoodRecord(food: FoodItem, event?: Event) {
    if (event) event.stopPropagation();
    const rec = this.registeredRecords()[food.id];
    if (!rec) return;

    this.editingFoodItem.set(food);
    this.editRecordError.set(null);
    this.editDishName.set(rec.plato_estimado || food.name || '');
    this.editMealType.set((rec.tipo_comida?.toUpperCase() as MealType) || food.mealType || 'SNACK_PM');
    this.editNotes.set(rec.notas || '');
    this.editManualProtein.set(Math.round((Number(rec.proteinas ?? food.protein) || 0) * 10) / 10);
    this.editManualCarbs.set(Math.round((Number(rec.carbohidratos ?? food.carbs) || 0) * 10) / 10);
    this.editManualFat.set(Math.round((Number(rec.grasas ?? food.fat) || 0) * 10) / 10);
    this.editSelectedCatalogIngredientId.set(null);

    const catalog = this.catalogIngredients();
    const savedIngs = Array.isArray(rec.ingredientes) ? rec.ingredientes : [];
    const parsedRows: ManualIngredientRow[] = [];

    for (let i = 0; i < savedIngs.length; i++) {
      const si = savedIngs[i];
      const name = String(si?.nombre || si?.name || '').trim();
      if (!name) continue;

      const matched = catalog.find(
        (c) => (si.ingredient_id && c.id === si.ingredient_id) || c.name.toLowerCase() === name.toLowerCase()
      );
      const qtyOrig = Number(si.cantidad_original ?? si.cantidad_g ?? 100) || 1;
      const gramsSaved = Number(si.cantidad_g ?? 100) || 100;
      const unitOrig = String(si.unidad_original || 'g');
      const mode: 'g' | 'portions' = si.modo === 'portions' ? 'portions' : 'g';

      const ingObj: CatalogIngredient = matched || {
        id: `saved_${i}_${Date.now()}`,
        name,
        unit: unitOrig,
        serving_size: mode === 'g' ? gramsSaved : 1,
        calories: Number(si.kcals || 0),
        protein: Number(si.proteinas_g || 0),
        carbs: Number(si.carbohidratos_g || 0),
        fats: Number(si.grasas_g || 0),
        unit_weight_grams: mode === 'portions' && qtyOrig > 0 ? Math.round((gramsSaved / qtyOrig) * 10) / 10 : gramsSaved,
      };

      parsedRows.push({
        rowId: `edit_${Date.now()}_${i}`,
        ingredientId: ingObj.id,
        ingredient: ingObj,
        quantity: qtyOrig,
        mode,
      });
    }

    // Fallback para platos o ingredientes sueltos planificados sin `rec.ingredientes` guardados
    if (parsedRows.length === 0 && food.dishItem?.ingredients?.length) {
      food.dishItem.ingredients.forEach((di, idx) => {
        const matched = catalog.find(
          (c) => (di.ingredient_id && c.id === di.ingredient_id) || c.name.toLowerCase() === di.name.toLowerCase()
        );
        const ingObj: CatalogIngredient = matched || {
          id: di.ingredient_id || di.id || `dish_ing_${idx}`,
          name: di.name,
          unit: di.unit || 'g',
          serving_size: Number(di.serving_size || 100),
          calories: Number(di.calories || 0),
          protein: Number(di.protein || 0),
          carbs: Number(di.carbs || 0),
          fats: Number(di.fats || 0),
          unit_weight_grams: di.unit_weight_grams,
        };
        parsedRows.push({
          rowId: `edit_dish_${Date.now()}_${idx}`,
          ingredientId: ingObj.id,
          ingredient: ingObj,
          quantity: Number(di.quantity || 1),
          mode: di.mode === 'portions' ? 'portions' : 'g',
        });
      });
    } else if (parsedRows.length === 0 && food.id.startsWith('loose_')) {
      const looseMatch = (this.currentDayMenu()?.looseIngredients || []).find(
        (li) => `loose_${li.id || li.name}_${li.mealType}` === food.id
      );
      if (looseMatch) {
        const matched = catalog.find(
          (c) => (looseMatch.ingredientId && c.id === looseMatch.ingredientId) || c.name.toLowerCase() === looseMatch.name.toLowerCase()
        );
        const ingObj: CatalogIngredient = matched || {
          id: looseMatch.ingredientId || looseMatch.id,
          name: looseMatch.name,
          unit: looseMatch.unit || 'g',
          serving_size: Number(looseMatch.servingSize || 100),
          calories: Number(looseMatch.calories || 0),
          protein: Number(looseMatch.protein || 0),
          carbs: Number(looseMatch.carbs || 0),
          fats: Number(looseMatch.fats || 0),
          unit_weight_grams: looseMatch.unitWeightGrams,
        };
        parsedRows.push({
          rowId: `edit_loose_${Date.now()}`,
          ingredientId: ingObj.id,
          ingredient: ingObj,
          quantity: Number(looseMatch.quantity || 1),
          mode: looseMatch.mode === 'portions' ? 'portions' : 'g',
        });
      }
    }

    this.editIngredientRows.set(parsedRows);
    this.editRecordMode.set(parsedRows.length > 0 ? 'INGREDIENTS' : 'MACROS');
    this.isEditRecordModalOpen.set(true);
  }

  onEditCatalogIngredientSelected(ingredientId: string | null) {
    if (!ingredientId) return;
    const found = this.catalogIngredients().find((ing) => ing.id === ingredientId);
    if (!found) return;
    const isGramUnit = this.isGramOrMlUnit(found.unit);
    const newRow: ManualIngredientRow = {
      rowId: `erow_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      ingredientId: found.id,
      ingredient: found,
      quantity: isGramUnit ? Math.max(10, Math.round(found.serving_size || 100)) : 1,
      mode: isGramUnit ? 'g' : 'portions',
    };
    this.editIngredientRows.update((rows) => [...rows, newRow]);
    this.editSelectedCatalogIngredientId.set(null);
  }

  updateEditRowQuantity(rowId: string, rawVal: number | string | null) {
    const parsed = rawVal === null || rawVal === '' ? 0 : Math.max(0, Number(rawVal) || 0);
    this.editIngredientRows.update((rows) =>
      rows.map((r) => (r.rowId === rowId ? { ...r, quantity: parsed } : r))
    );
  }

  updateEditRowMode(rowId: string, newMode: 'g' | 'portions') {
    this.editIngredientRows.update((rows) =>
      rows.map((r) => {
        if (r.rowId !== rowId || r.mode === newMode) return r;
        const optIng = this.toOptimizerIngredient(r.ingredient);
        if (newMode === 'portions') {
          const gramsNow = getGramsForQuantity(optIng, r.quantity, r.mode);
          const gramsPerPortion = getGramsForQuantity(optIng, 1, 'portions') || 100;
          const nextPortions = Math.max(0.25, Math.round((gramsNow / gramsPerPortion) * 4) / 4);
          return { ...r, mode: 'portions', quantity: nextPortions };
        } else {
          const gramsNow = Math.max(1, Math.round(getGramsForQuantity(optIng, r.quantity, r.mode)));
          return { ...r, mode: 'g', quantity: gramsNow };
        }
      })
    );
  }

  removeEditIngredientRow(rowId: string) {
    this.editIngredientRows.update((rows) => rows.filter((r) => r.rowId !== rowId));
  }

  getEditRowSummary(rowId: string) {
    const found = this.editIngredientDetails().find((d) => d.row.rowId === rowId);
    return found || { kcal: 0, protein: 0, carbs: 0, fat: 0, grams: 0 };
  }

  async saveEditedFoodRecord() {
    const food = this.editingFoodItem();
    if (!food || !this.isEditRecordValid() || this.isSavingEditRecord()) return;

    const rec = this.registeredRecords()[food.id];
    const curDateStr = this.formatDateYMD(this.selectedDate());
    const idOriginal = rec?.id_original || `${curDateStr}_${food.id}`;

    this.isSavingEditRecord.set(true);
    this.editRecordError.set(null);

    try {
      let calorias = 0;
      let proteinas = 0;
      let carbohidratos = 0;
      let grasas = 0;
      let ingredientes: FormattedRecordIngredient[] | null = null;
      let dishName = this.editDishName().trim();

      if (this.editRecordMode() === 'INGREDIENTS') {
        const totals = this.editIngredientsTotals();
        const validDetails = this.editIngredientDetails().filter((d) => d.row.quantity > 0);
        calorias = totals.kcal;
        proteinas = totals.protein;
        carbohidratos = totals.carbs;
        grasas = totals.fat;
        ingredientes = validDetails.map((d) => d.formatted);
        if (!dishName) {
          dishName = validDetails.map((d) => d.row.ingredient.name).join(' + ') || food.name;
        }
      } else {
        proteinas = Math.round((Math.max(0, Number(this.editManualProtein()) || 0)) * 10) / 10;
        carbohidratos = Math.round((Math.max(0, Number(this.editManualCarbs()) || 0)) * 10) / 10;
        grasas = Math.round((Math.max(0, Number(this.editManualFat()) || 0)) * 10) / 10;
        calorias = this.editManualKcal();
        if (!dishName) dishName = food.name;
        ingredientes = [
          {
            ingredient_id: null,
            nombre: dishName,
            cantidad_display: '1 porción',
            cantidad_original: 1,
            unidad_original: 'porción',
            modo: 'portions',
            cantidad_g: 100,
            kcals: calorias,
            proteinas_g: proteinas,
            carbohidratos_g: carbohidratos,
            grasas_g: grasas,
          },
        ];
      }

      const updates = {
        plato_estimado: dishName,
        tipo_comida: this.editMealType(),
        calorias,
        proteinas,
        carbohidratos,
        grasas,
        notas: this.editNotes().trim() || null,
        ingredientes,
      };

      await firstValueFrom(this.intakeService.updateFoodRecord(idOriginal, updates));

      // Actualizar estado local inmediatamente
      this.registeredRecords.update((curr) => ({
        ...curr,
        [food.id]: { ...(curr[food.id] || {}), ...updates },
      }));

      this.additionalMockFoods.update((items) =>
        items.map((item) =>
          item.id === food.id
            ? {
                ...item,
                name: dishName,
                mealType: this.editMealType(),
                kcal: calorias,
                protein: proteinas,
                carbs: carbohidratos,
                fat: grasas,
              }
            : item
        )
      );

      this.isEditRecordModalOpen.set(false);
      this.editingFoodItem.set(null);
      this.loadNutritionHistory();
    } catch (err: any) {
      this.editRecordError.set(err?.error?.detail || err?.message || 'No se pudo actualizar el registro.');
    } finally {
      this.isSavingEditRecord.set(false);
    }
  }

  onAdherenceChange(adh: '100' | 'ADAPTATION' | 'FREE' | null) {
    this.selectedAdherence.set(adh);
    if (adh === '100') {
      this.showManualIngredientsOverlay.set(false);
      this.customCalcMode.set('AI');
    }
    if (adh === 'FREE') {
      // Fuera del plan: no asociar ni obligar a seleccionar platillos del plan
      this.selectedFoodItemsForLog.set([]);
      this.targetFoodItem.set(null);
      this.selectedDishFor100.set(null);
      this.showPlannedFoodsOverlay.set(false);
      this.notesText.set('');
    } else if (adh === 'ADAPTATION') {
      // Adaptación: deseleccionar por defecto todos los platillos/ingredientes del plan (opcional seleccionar alguno)
      this.selectedFoodItemsForLog.set([]);
      this.targetFoodItem.set(null);
      this.selectedDishFor100.set(null);
      this.notesText.set('');
    } else if (adh === '100') {
      // 100% en el plan: preseleccionar obligatoriamente los alimentos del tipo de comida actual
      const type = this.selectedMealType();
      if (type && this.selectedFoodItemsForLog().length === 0) {
        const unloggedFoods = this.getFoodsForMeal(type).filter((f) => !f.isLogged);
        const foodsToSelect = unloggedFoods.length > 0 ? unloggedFoods : this.getFoodsForMeal(type);
        this.selectedFoodItemsForLog.set(foodsToSelect);
        this.targetFoodItem.set(foodsToSelect[0] || null);
        this.selectedDishFor100.set(foodsToSelect[0] || null);
      }
      this.syncNotesWithSelectedFoods();
      this.syncPlanIngredientsToManual();
    }
  }

  selectDishFor100(dish: FoodItem) {
    this.selectedDishFor100.set(dish);
    this.selectedMealType.set(dish.mealType);
    this.notesText.set(`${dish.name} (${this.formatQuantity(dish.portion, dish.unit)})`);
  }

  openRecipeDetails(dish?: DishItem, event?: Event) {
    if (event) {
      event.preventDefault();
      event.stopPropagation();
    }
    if (!dish) return;
    this.selectedDishForDetails.set(dish);
    this.isRecipeDetailsOpen.set(true);
  }

  // Handler al presionar el check de alguna receta:
  // - Si no está registrado ese día: se presenta obligatoriamente el formulario de registrar comida.
  // - Si ya está registrado: al hacer uncheck se deshabilita (is_active = false) sin borrarlo; un segundo check lo vuelve a habilitar.
  handleFoodCheckClick(food: FoodItem, event?: Event) {
    if (event) {
      event.stopPropagation();
    }
    if (!this.canLogForSelectedDate()) {
      return;
    }

    const rec = this.registeredRecords()[food.id];
    const curDateStr = this.formatDateYMD(this.selectedDate());
    const idOriginal = `${curDateStr}_${food.id}`;
    const logKey = this.getLogKey(food.id);

    if (!rec) {
      this.openRegisterModal(food.mealType, food);
    } else {
      const nextActive = !food.isLogged;
      this.intakeService.updateFoodRecordStatus(idOriginal, nextActive).subscribe({
        next: () => {
          this.registeredRecords.update((curr) => ({
            ...curr,
            [food.id]: { ...(curr[food.id] || {}), is_active: nextActive },
          }));
          this.loggedFoodMap.update((map) => ({
            ...map,
            [logKey]: nextActive,
          }));
          this.loadNutritionHistory();
        },
        error: (err) => {
          console.error('Error actualizando is_active en registros_nutricionales_pruebas:', err);
          this.registeredRecords.update((curr) => ({
            ...curr,
            [food.id]: { ...(curr[food.id] || {}), is_active: nextActive },
          }));
          this.loggedFoodMap.update((map) => ({
            ...map,
            [logKey]: nextActive,
          }));
          this.loadNutritionHistory();
        },
      });
    }
  }

  // Abrir modal de registro
  openRegisterModal(mealType?: MealType, food?: FoodItem) {
    if (!this.canLogForSelectedDate()) {
      return;
    }
    this.registerError.set(null);
    this.resetPhotoEstimationState();
    this.customCalcMode.set('AI');
    this.showManualIngredientsOverlay.set(false);
    this.manualIngredientRows.set([]);
    this.selectedCatalogIngredientId.set(null);
    this.sendToWhatsappGroup.set(true);
    this.aiEstimationLoadedForReview.set(false);
    this.isCopyFromLoggedMode.set(false);
    this.registerTargetDate.set(this.formatDateYMD(this.selectedDate()));
    const isGeneralFreeRegister = !mealType && !food;
    const chosenType = food ? food.mealType : (mealType || 'LUNCH');
    this.selectedMealType.set(chosenType);

    if (isGeneralFreeRegister) {
      // Abierto desde "+ REGISTRAR COMIDA" junto a PLAN DE HOY: por defecto Fuera del plan y sin platillos obligatorios
      this.selectedFoodItemsForLog.set([]);
      this.targetFoodItem.set(null);
      this.selectedDishFor100.set(null);
      this.notesText.set('');
      this.existingMealPhotoUrl.set(this.getExistingPhotoForMeal(chosenType));
      this.uploadedPhotoUrl.set(null);
      this.selectedFile.set(null);
      this.selectedAdherence.set('FREE');
      this.isRegisterModalOpen.set(true);
      return;
    }

    if (food) {
      // Si se hizo click en un alimento específico, seleccionarlo inicialmente
      this.selectedFoodItemsForLog.set([food]);
      this.targetFoodItem.set(food);
      this.selectedDishFor100.set(food);
      this.notesText.set(`${food.name} (${this.formatQuantity(food.portion, food.unit)})`);
    } else {
      // Si se abrió desde la comida en general, preseleccionar los alimentos no registrados de esa comida
      const unloggedFoods = this.getFoodsForMeal(chosenType).filter((f) => !f.isLogged);
      const foodsToSelect = unloggedFoods.length > 0 ? unloggedFoods : this.getFoodsForMeal(chosenType);
      this.selectedFoodItemsForLog.set(foodsToSelect);
      this.targetFoodItem.set(foodsToSelect[0] || null);
      this.selectedDishFor100.set(foodsToSelect[0] || null);
      if (foodsToSelect.length > 0) {
        this.notesText.set(
          foodsToSelect.map((f) => `${f.name} (${this.formatQuantity(f.portion, f.unit)})`).join(', ')
        );
      } else {
        this.notesText.set('');
      }
    }

    const existingPhoto = this.getExistingPhotoForMeal(chosenType);
    this.existingMealPhotoUrl.set(existingPhoto);
    this.uploadedPhotoUrl.set(null);
    this.selectedFile.set(null);
    this.selectedAdherence.set('100');
    this.showPlannedFoodsOverlay.set(false);
    this.syncPlanIngredientsToManual();
    this.isRegisterModalOpen.set(true);
  }

  onRegisterModalHide() {
    this.photoAnalysisSub?.unsubscribe();
    this.photoAnalysisSub = null;
    this.isAnalyzingPhoto.set(false);
    this.showPlannedFoodsOverlay.set(false);
    this.showManualIngredientsOverlay.set(false);
  }

  // Manejar selección de foto desde input file
  onPhotoSelected(event: Event) {
    const input = event.target as HTMLInputElement;
    if (input.files && input.files[0]) {
      this.registerError.set(null);
      const file = input.files[0];
      this.selectedFile.set(file);
      this.lastAnalyzedSignature = null;
      const reader = new FileReader();
      reader.onload = (e: any) => {
        this.uploadedPhotoUrl.set(e.target.result);
      };
      reader.readAsDataURL(file);
      input.value = '';
    }
  }

  // Remover foto seleccionada
  removePhoto() {
    this.uploadedPhotoUrl.set(null);
    this.selectedFile.set(null);
    this.registerError.set(null);
    this.resetPhotoEstimationState();
  }

  // Foto de prueba para agilizar testing
  useDemoPhoto() {
    this.registerError.set(null);
    this.uploadedPhotoUrl.set(
      'https://images.unsplash.com/photo-1546069901-ba9599a7e63c?auto=format&fit=crop&w=600&q=80',
    );
    this.selectedFile.set(null);
    this.lastAnalyzedSignature = null;
  }

  resetPhotoEstimationState() {
    this.photoAnalysisSub?.unsubscribe();
    this.photoAnalysisSub = null;
    this.lastAnalyzedSignature = null;
    this.isAnalyzingPhoto.set(false);
    this.photoAnalysisError.set(null);
    this.photoEstimationResult.set(null);
    this.resolvedCustomNutrition.set(null);
  }

  private formatPhotoAnalysisError(err: any): string {
    const serverDetail = typeof err?.error?.detail === 'string' ? err.error.detail.trim() : '';
    if (serverDetail) {
      return serverDetail;
    }
    const status = Number(err?.status ?? -1);
    if (err?.name === 'TimeoutError' || status === 504 || status === 408) {
      return 'El análisis con IA tardó demasiado en responder. Intenta de nuevo o registra usando Ingredientes.';
    }
    if (status === 0) {
      return 'No se pudo conectar con el servicio de IA (tiempo agotado o conexión interrumpida). Intenta de nuevo o usa Ingredientes.';
    }
    if (status >= 500) {
      return 'El servicio de análisis IA presentó un error temporal. Intenta nuevamente en unos segundos.';
    }
    const rawMsg = typeof err?.message === 'string' ? err.message : '';
    if (rawMsg && !rawMsg.startsWith('Http failure response')) {
      return rawMsg;
    }
    return 'No se pudo analizar la fotografía con IA. Intenta de nuevo o registra por Ingredientes.';
  }

  triggerPhotoAnalysisIfNeeded(force: boolean = false) {
    const photoUrl = this.uploadedPhotoUrl();
    if (!photoUrl || !this.requiresCustomNutrition()) {
      return;
    }

    const file = this.selectedFile();
    const signature = file
      ? `file:${file.name}:${file.size}:${file.lastModified}`
      : `url:${photoUrl}`;

    if (
      !force &&
      signature === this.lastAnalyzedSignature &&
      (this.isAnalyzingPhoto() || this.photoEstimationResult() || this.photoAnalysisError())
    ) {
      return;
    }

    this.photoAnalysisSub?.unsubscribe();
    this.lastAnalyzedSignature = signature;
    this.isAnalyzingPhoto.set(true);
    this.photoAnalysisError.set(null);
    this.photoEstimationResult.set(null);

    this.photoAnalysisSub = this.intakeService
      .analyzeFoodPhoto({
        file,
        imageUrl: file ? null : photoUrl,
        mealType: this.selectedMealType(),
        notes: this.notesText(),
      })
      .subscribe({
        next: (estimation) => {
          this.photoEstimationResult.set(estimation);
          this.photoAnalysisError.set(null);
          this.isAnalyzingPhoto.set(false);
        },
        error: (err) => {
          const detail = this.formatPhotoAnalysisError(err);
          this.photoAnalysisError.set(detail);
          this.photoEstimationResult.set(null);
          this.isAnalyzingPhoto.set(false);
        },
      });
  }

  // Enviar reporte y registrar comida en Supabase Storage (Intake_Food_Report) y registros_nutricionales_pruebas
  async submitRegisterFood() {
    const canLogTarget = this.isCopyFromLoggedMode()
      ? this.allowedRegisterDateOptions().some((o) => o.value === this.registerTargetDate())
      : this.canLogForSelectedDate();
    if (!canLogTarget || !this.isRegisterFormValid() || this.isSubmittingFood()) return;

    this.registerError.set(null);
    this.isSubmittingFood.set(true);
    try {
      const curDateStr = this.registerTargetDate() || this.formatDateYMD(this.selectedDate());
      const [ty, tm, td] = curDateStr.split('-').map(Number);
      const targetDateObj = ty && tm && td ? new Date(ty, tm - 1, td) : this.selectedDate();
      const athlete = this.athleteService.currentAthlete();
      const email = athlete?.email || this.authService.currentSession()?.avatar?.email || 'heydi0811@gmail.com';
      const athleteName = athlete?.first_name
        ? `${athlete.first_name} ${athlete.last_name || ''}`.trim()
        : (athlete?.username || 'Atleta');
      const athleteId = this.currentAthleteId() || 'ath';
      const chosenMealTypeForAi = this.selectedMealType();
      const file = this.selectedFile();

      // 0. Si el usuario eligió "Calcular con IA" y aún no ha revisado/editado la estimación:
      // Analizar primero SIN subir a Storage ni enviar a WhatsApp, cargando todo editable en Ingredientes.
      if (
        this.requiresCustomNutrition() &&
        this.customCalcMode() === 'AI' &&
        !this.resolvedCustomNutrition()?.isValid
      ) {
        const existingPhoto = this.existingMealPhotoUrl();
        this.isAnalyzingPhoto.set(true);
        this.photoAnalysisError.set(null);
        try {
          const estimation = await firstValueFrom(
            this.intakeService.analyzeFoodPhoto({
              file: file,
              imageUrl: file ? null : existingPhoto,
              mealType: chosenMealTypeForAi,
              notes: this.notesText(),
            })
          );
          this.photoEstimationResult.set(estimation);
          this.populateEditableIngredientsFromAiEstimation(estimation, chosenMealTypeForAi);
          this.aiEstimationLoadedForReview.set(true);
          this.customCalcMode.set('INGREDIENTS');
          this.showPlannedFoodsOverlay.set(false);
          this.showManualIngredientsOverlay.set(true);
        } catch (aiErr: any) {
          const detail = this.formatPhotoAnalysisError(aiErr);
          this.photoAnalysisError.set(detail);
          this.registerError.set(detail);
        } finally {
          this.isAnalyzingPhoto.set(false);
          this.isSubmittingFood.set(false);
        }
        return;
      }

      // 1. Subir imagen al bucket Intake_Food_Report de Supabase
      let photoUrl = this.uploadedPhotoUrl() || '';
      if (file) {
        try {
          photoUrl = await this.intakeService.uploadFoodReportImage(file, athleteId);
        } catch (uploadErr: any) {
          console.error('Error subiendo imagen al bucket Intake_Food_Report:', uploadErr);
          const detailMsg = uploadErr?.message || uploadErr?.error?.detail || 'Error subiendo la foto a Supabase Storage.';
          this.registerError.set(`No se pudo subir la foto: ${detailMsg}. Asegúrate de crear el bucket "Intake_Food_Report" en Supabase Storage.`);
          this.isSubmittingFood.set(false);
          return; // DETIENE EL REGISTRO: no se guarda en la base de datos si la foto falló
        }
      }

      // Validar que la foto no sea una cadena base64 local si se seleccionó archivo
      if (file && (!photoUrl || photoUrl.startsWith('data:'))) {
        this.registerError.set('La foto no pudo guardarse en Supabase Storage. El registro ha sido cancelado.');
        this.isSubmittingFood.set(false);
        return;
      }

      // 2. Determinar alimentos vinculados a registrar y calcular macros con IA al registrar si es Adaptación/Libre
      const selectedItems = this.selectedFoodItemsForLog();
      const chosenMealType = this.selectedMealType();
      const adherence = this.selectedAdherence();
      let resolvedCustom = this.resolvedCustomNutrition();

      const isPlanEditedWithIngredients =
        adherence === '100' &&
        this.planIngredientsCustomized() &&
        this.manualIngredientsTotals().hasValidItems;

      if (
        (this.requiresCustomNutrition() && this.customCalcMode() === 'INGREDIENTS') ||
        isPlanEditedWithIngredients
      ) {
        const totals = this.manualIngredientsTotals();
        const validDetails = this.manualIngredientDetails().filter((d) => d.row.quantity > 0);
        const joinedNames = validDetails.map((d) => d.row.ingredient.name).join(' + ');
        resolvedCustom = {
          mode: 'INGREDIENTS',
          dishName:
            (isPlanEditedWithIngredients
              ? selectedItems.map((f) => f.name).join(' + ')
              : this.notesText()?.trim()) ||
            joinedNames ||
            this.mealDefinitions[chosenMealType]?.title ||
            'Plato',
          kcal: totals.kcal,
          protein: totals.protein,
          carbs: totals.carbs,
          fat: totals.fat,
          ingredients: validDetails.map((d) => d.formatted),
          isValid: totals.hasValidItems,
        };
        this.resolvedCustomNutrition.set(resolvedCustom);
      }

      if (adherence !== 'FREE' && selectedItems.length > 0) {
        const isAdaptation = (adherence === 'ADAPTATION' || isPlanEditedWithIngredients) && !!resolvedCustom;
        const adaptedSplits = isAdaptation
          ? this.splitNutritionForSelectedItems(selectedItems, resolvedCustom!)
          : null;

        // Enfoque A: Registrar cada alimento seleccionado con la misma foto_url
        const savePromises = selectedItems.map(async (food, idx) => {
          const foodId = food.id;
          const existingActive = this.registeredRecords()[foodId]?.is_active === true;
          const idOriginal = existingActive
            ? `${curDateStr}_${foodId}_${Date.now().toString(36)}`
            : `${curDateStr}_${foodId}`;
          const adapted = adaptedSplits ? adaptedSplits[idx] : null;
          const calories = adapted ? adapted.kcal : food.kcal;
          const protein = adapted ? adapted.protein : food.protein;
          const carbs = adapted ? adapted.carbs : food.carbs;
          const fat = adapted ? adapted.fat : food.fat;
          const dishTitle = adapted ? adapted.dishTitle : food.name;

          let formattedIngredients: any[] | null = null;
          if (adapted) {
            formattedIngredients = adapted.ingredients;
          } else if (food.dishItem) {
            const dish = food.dishItem;
            const activeDish =
              dish.isOptimizerActive && dish.optimizerTargets
                ? applyOptimizationToDish(dish)
                : dish;

            formattedIngredients = (activeDish.ingredients || []).map((di: any) => {
              const raw = di.rawIngredientObj || {};
              const ingObj = {
                id: di.ingredient_id || raw.id || di.id,
                name: di.name || raw.name || 'Ingrediente',
                unit: di.unit || raw.unit || 'g',
                calories: Number(di.calories ?? raw.calories ?? 0),
                protein: Number(di.protein ?? raw.protein ?? 0),
                carbs: Number(di.carbs ?? raw.carbs ?? 0),
                fats: Number(di.fats ?? raw.fats ?? 0),
                serving_size: Number(di.serving_size ?? raw.serving_size ?? 100),
                unit_weight_grams: Number(
                  di.unit_weight_grams ?? raw.unit_weight_grams ?? (di.serving_size ?? 100)
                ),
              };

              const grams = getGramsForQuantity(ingObj, Number(di.quantity || 0), di.mode);
              const macros = calculateIngredientMacros(ingObj, Number(di.quantity || 0), di.mode);
              const displayQty = formatQuantity(
                Number(di.quantity || 0),
                di.unit || ingObj.unit,
                di.mode
              );

              const rawId = String(ingObj.id || '');
              const isSynthetic = !rawId || rawId.startsWith('plan_') || rawId.startsWith('dish_ing_');
              return {
                ingredient_id: isSynthetic ? null : rawId,
                nombre: ingObj.name,
                cantidad_display: displayQty,
                cantidad_original: Number(di.quantity || 0),
                unidad_original: di.unit || ingObj.unit || 'g',
                modo: di.mode || 'g',
                cantidad_g: Math.round(grams * 10) / 10,
                kcals: Math.round(macros.calories),
                proteinas_g: Math.round(macros.protein * 10) / 10,
                grasas_g: Math.round(macros.fat * 10) / 10,
                carbohidratos_g: Math.round(macros.carbs * 10) / 10,
              };
            });
          } else {
            // Ingrediente suelto del plan o alimento sin receta desglosada
            formattedIngredients = [
              {
                nombre: food.name,
                cantidad_display: this.formatQuantity(food.portion, food.unit),
                cantidad_original: Number(food.portion || 0),
                unidad_original: food.unit || 'g',
                modo: food.unit === 'g' || food.unit === 'ml' ? 'g' : 'portions',
                cantidad_g: Number(food.portion || 0),
                kcals: Number(food.kcal || 0),
                proteinas_g: Number(food.protein || 0),
                grasas_g: Number(food.fat || 0),
                carbohidratos_g: Number(food.carbs || 0),
              },
            ];
          }

          const nowForTs = new Date();
          const hh = String(nowForTs.getUTCHours()).padStart(2, '0');
          const mm = String(nowForTs.getUTCMinutes()).padStart(2, '0');
          const ss = String(nowForTs.getUTCSeconds()).padStart(2, '0');
          const recordPayload = {
            id_original: idOriginal,
            email: email,
            nombre: athleteName,
            tipo_comida: chosenMealType,
            adherencia: adherence,
            foto_url: photoUrl,
            notas: this.notesText()?.trim() || null,
            is_active: true,
            calorias: calories,
            proteinas: protein,
            carbohidratos: carbs,
            grasas: fat,
            plato_estimado: dishTitle,
            ingredientes: formattedIngredients,
            timestamp: `${curDateStr} ${hh}:${mm}:${ss}`,
          };

          await this.intakeService.createFoodRecord(recordPayload).toPromise();

          return { foodId, recordPayload, formattedIngredients };
        });

        const results = await Promise.all(savePromises);

        // Actualizar estados reactivos locales
        const regUpdates: Record<string, any> = {};
        const logMapUpdates: Record<string, boolean> = {};
        for (const res of results) {
          regUpdates[res.foodId] = res.recordPayload;
          logMapUpdates[this.getLogKey(res.foodId)] = true;
        }
        this.registeredRecords.update((curr) => ({ ...curr, ...regUpdates }));
        this.loggedFoodMap.update((map) => ({ ...map, ...logMapUpdates }));

        const combinedTitle = isAdaptation
          ? (resolvedCustom!.dishName?.trim() || selectedItems.map((f) => f.name).join(' + '))
          : selectedItems.map((f) => f.name).join(' + ');
        const totalKcals = isAdaptation
          ? resolvedCustom!.kcal
          : selectedItems.reduce((acc, f) => acc + f.kcal, 0);
        const totalP = isAdaptation
          ? resolvedCustom!.protein
          : selectedItems.reduce((acc, f) => acc + f.protein, 0);
        const totalC = isAdaptation
          ? resolvedCustom!.carbs
          : selectedItems.reduce((acc, f) => acc + f.carbs, 0);
        const totalG = isAdaptation
          ? resolvedCustom!.fat
          : selectedItems.reduce((acc, f) => acc + f.fat, 0);
        const allIngredients = isAdaptation
          ? resolvedCustom!.ingredients
          : results.flatMap((r) => r.formattedIngredients || []);

        const localPhotoData = this.uploadedPhotoUrl() || photoUrl || '';

        // Cerrar modal
        this.isRegisterModalOpen.set(false);
        this.targetFoodItem.set(null);
        this.selectedDishFor100.set(null);
        this.selectedFoodItemsForLog.set([]);
        this.selectedFile.set(null);
        this.uploadedPhotoUrl.set(null);
        this.selectedAdherence.set(null);
        this.notesText.set('');
        this.resetPhotoEstimationState();

        this.loadNutritionHistory();

        const dishes =
          selectedItems.length > 1
            ? selectedItems.map((f, idx) => ({
              name: adaptedSplits ? adaptedSplits[idx].dishTitle : f.name,
              portionText: `${f.portion} ${f.unit}`,
              kcal: adaptedSplits ? adaptedSplits[idx].kcal : f.kcal,
            }))
            : undefined;

        const storyDateFormatted = this.getStoryDateFormatted(targetDateObj);
        const storyMealTitle = translateMealType(this.mealDefinitions[chosenMealType]?.title || chosenMealType);

        // 5. Disparar envío automático a WhatsApp con foto + overlay Anillo de Macros
        this.intakeService.pendingWhatsappMealStory.set({
          recordId: results[0]?.recordPayload?.id_original || `${curDateStr}_${Date.now()}`,
          photoUrl: localPhotoData || photoUrl || '',
          fallbackPhotoUrl: photoUrl || '',
          dateFormatted: storyDateFormatted,
          mealTitle: storyMealTitle,
          dishName: combinedTitle,
          kcal: totalKcals,
          protein: totalP,
          carbs: totalC,
          fat: totalG,
          athleteName,
          sendToWhatsappGroup: this.sendToWhatsappGroup(),
        });

        // 6. Abrir automáticamente la vista de Historia para compartir
        this.openStoryShareModal({
          photoUrl: localPhotoData,
          dateFormatted: storyDateFormatted,
          mealTitle: storyMealTitle,
          dishName: combinedTitle,
          emoji: selectedItems[0]?.emoji || '🍲',
          portionText:
            selectedItems.length > 1
              ? `${selectedItems.length} alimentos`
              : `${selectedItems[0].portion} ${selectedItems[0].unit}`,
          kcal: totalKcals,
          protein: totalP,
          carbs: totalC,
          fat: totalG,
          ingredients: allIngredients.length > 0 ? allIngredients : null,
          dishId: selectedItems[0]?.id,
          dishes: dishes,
        });
      } else {
        // Registro custom fuera de menú (sin platillos planificados seleccionados)
        const foodId = `custom_${Date.now()}`;
        const idOriginal = `${curDateStr}_${foodId}`;
        const calories = Math.round(resolvedCustom?.kcal ?? 0);
        const protein = Math.round((resolvedCustom?.protein ?? 0) * 10) / 10;
        const carbs = Math.round((resolvedCustom?.carbs ?? 0) * 10) / 10;
        const fat = Math.round((resolvedCustom?.fat ?? 0) * 10) / 10;
        const dishTitle =
          resolvedCustom?.dishName?.trim() ||
          this.notesText()?.trim() ||
          `Registro de ${chosenMealType}`;
        const customIngredients =
          resolvedCustom && resolvedCustom.ingredients.length > 0 ? resolvedCustom.ingredients : null;

        const nowForTs = new Date();
        const hh = String(nowForTs.getUTCHours()).padStart(2, '0');
        const mm = String(nowForTs.getUTCMinutes()).padStart(2, '0');
        const ss = String(nowForTs.getUTCSeconds()).padStart(2, '0');
        const recordPayload = {
          id_original: idOriginal,
          email: email,
          nombre: athleteName,
          tipo_comida: chosenMealType,
          adherencia: adherence,
          foto_url: photoUrl,
          notas: this.notesText()?.trim() || null,
          is_active: true,
          calorias: calories,
          proteinas: protein,
          carbohidratos: carbs,
          grasas: fat,
          plato_estimado: dishTitle,
          ingredientes: customIngredients,
          timestamp: `${curDateStr} ${hh}:${mm}:${ss}`,
        };

        await this.intakeService.createFoodRecord(recordPayload).toPromise();

        const newFood: FoodItem & { targetDate: string } = {
          id: foodId,
          targetDate: curDateStr,
          name: dishTitle,
          emoji:
            chosenMealType === 'BREAKFAST'
              ? '🍳'
              : chosenMealType === 'LUNCH'
                ? '🍲'
                : chosenMealType === 'DINNER'
                  ? '🥗'
                  : chosenMealType === 'DRINK'
                    ? '🥤'
                    : '🥪',
          mealType: chosenMealType,
          portion: 1,
          unit: 'porción',
          kcal: calories,
          protein: protein,
          carbs: carbs,
          fat: fat,
          isLogged: true,
          coverImageUrl: photoUrl || null,
        };
        this.additionalMockFoods.update((items) => [...items, newFood]);

        const logKey = this.getLogKey(foodId);
        this.registeredRecords.update((curr) => ({
          ...curr,
          [foodId]: recordPayload,
        }));
        this.loggedFoodMap.update((map) => ({ ...map, [logKey]: true }));

        const localPhotoData = this.uploadedPhotoUrl() || photoUrl || '';

        // Cerrar modal
        this.isRegisterModalOpen.set(false);
        this.targetFoodItem.set(null);
        this.selectedDishFor100.set(null);
        this.selectedFoodItemsForLog.set([]);
        this.selectedFile.set(null);
        this.uploadedPhotoUrl.set(null);
        this.selectedAdherence.set(null);
        this.notesText.set('');
        this.resetPhotoEstimationState();

        this.loadNutritionHistory();

        const customStoryDateFormatted = this.getStoryDateFormatted(targetDateObj);
        const customStoryMealTitle = translateMealType(
          this.mealDefinitions[chosenMealType]?.title || chosenMealType
        );

        // Disparar envío automático a WhatsApp con foto + overlay Anillo de Macros
        this.intakeService.pendingWhatsappMealStory.set({
          recordId: idOriginal,
          photoUrl: localPhotoData || photoUrl || '',
          fallbackPhotoUrl: photoUrl || '',
          dateFormatted: customStoryDateFormatted,
          mealTitle: customStoryMealTitle,
          dishName: dishTitle,
          kcal: calories,
          protein: protein,
          carbs: carbs,
          fat: fat,
          athleteName,
          sendToWhatsappGroup: this.sendToWhatsappGroup(),
        });

        this.openStoryShareModal({
          photoUrl: localPhotoData,
          dateFormatted: customStoryDateFormatted,
          mealTitle: customStoryMealTitle,
          dishName: dishTitle,
          emoji:
            chosenMealType === 'BREAKFAST' ? '🍳' : chosenMealType === 'LUNCH' ? '🍲' : '🥗',
          portionText: `1 porción`,
          kcal: calories,
          protein: protein,
          carbs: carbs,
          fat: fat,
          ingredients: customIngredients,
          dishId: foodId,
        });
      }
    } catch (err: any) {
      console.error('Error guardando en registros_nutricionales_pruebas:', err);
      const detail = err?.error?.detail || err?.message || 'Error guardando en la base de datos.';
      this.registerError.set(`Error al guardar en registros nutricionales: ${detail}`);
    } finally {
      this.isSubmittingFood.set(false);
    }
  }

  private splitNutritionForSelectedItems(
    items: FoodItem[],
    resolved: ResolvedCustomNutrition
  ): Array<{
    food: FoodItem;
    kcal: number;
    protein: number;
    carbs: number;
    fat: number;
    dishTitle: string;
    ingredients: any[] | null;
  }> {
    const count = items.length;
    if (count === 1) {
      return [
        {
          food: items[0],
          kcal: Math.round(resolved.kcal),
          protein: Math.round(resolved.protein * 10) / 10,
          carbs: Math.round(resolved.carbs * 10) / 10,
          fat: Math.round(resolved.fat * 10) / 10,
          dishTitle: resolved.dishName?.trim() || items[0].name,
          ingredients: resolved.ingredients.length > 0 ? resolved.ingredients : null,
        },
      ];
    }

    const totalBaseKcal = items.reduce((sum, f) => sum + Math.max(0, f.kcal), 0);
    let remKcal = Math.round(resolved.kcal);
    let remP = Math.round(resolved.protein * 10) / 10;
    let remC = Math.round(resolved.carbs * 10) / 10;
    let remF = Math.round(resolved.fat * 10) / 10;

    return items.map((food, idx) => {
      const isLast = idx === count - 1;
      const ratio = totalBaseKcal > 0 ? Math.max(0, food.kcal) / totalBaseKcal : 1 / count;
      const kcal = isLast ? Math.max(0, remKcal) : Math.round(resolved.kcal * ratio);
      const protein = isLast
        ? Math.max(0, Math.round(remP * 10) / 10)
        : Math.round(resolved.protein * ratio * 10) / 10;
      const carbs = isLast
        ? Math.max(0, Math.round(remC * 10) / 10)
        : Math.round(resolved.carbs * ratio * 10) / 10;
      const fat = isLast
        ? Math.max(0, Math.round(remF * 10) / 10)
        : Math.round(resolved.fat * ratio * 10) / 10;

      remKcal -= kcal;
      remP -= protein;
      remC -= carbs;
      remF -= fat;

      return {
        food,
        kcal,
        protein,
        carbs,
        fat,
        dishTitle: idx === 0 && resolved.dishName?.trim() ? resolved.dishName.trim() : food.name,
        ingredients: idx === 0 && resolved.ingredients.length > 0 ? resolved.ingredients : null,
      };
    });
  }

  private resolveIngredientsForFoodList(foods: FoodItem[]): any[] {
    const recordsMap = this.registeredRecords();
    const parseStored = (raw: any): any[] | null => {
      if (typeof raw === 'string') {
        try {
          const parsed = JSON.parse(raw);
          return Array.isArray(parsed) ? parsed : null;
        } catch {
          return null;
        }
      }
      return Array.isArray(raw) ? raw : null;
    };

    const hasAnyAdaptedStored = foods.some((f) => {
      const rec = recordsMap[f.id];
      const parsed = parseStored(rec?.ingredientes);
      return rec?.adherencia && rec.adherencia !== '100' && parsed && parsed.length > 0;
    });

    return foods.flatMap((f) => {
      const sRec = recordsMap[f.id];
      const storedIngs = parseStored(sRec?.ingredientes);
      if (storedIngs && storedIngs.length > 0) {
        return storedIngs;
      }

      const isAdaptedOrFree = !!sRec?.adherencia && sRec.adherencia !== '100';

      if (isAdaptedOrFree) {
        if (hasAnyAdaptedStored) {
          return [];
        }
        return [
          {
            nombre: sRec.plato_estimado || f.name,
            cantidad_display: this.formatQuantity(f.portion, f.unit),
            cantidad_original: Number(f.portion || 0),
            unidad_original: f.unit || 'g',
            modo: f.unit === 'g' || f.unit === 'ml' ? 'g' : 'portions',
            cantidad_g: Number(f.portion || 0),
            kcals: Number(f.kcal || 0),
            proteinas_g: Number(f.protein || 0),
            grasas_g: Number(f.fat || 0),
            carbohidratos_g: Number(f.carbs || 0),
          },
        ];
      }

      if (f.dishItem && f.dishItem.ingredients && f.dishItem.ingredients.length > 0) {
        const activeDish =
          f.dishItem.isOptimizerActive && f.dishItem.optimizerTargets
            ? applyOptimizationToDish(f.dishItem)
            : f.dishItem;
        return (activeDish.ingredients || []).map((di: any) => {
          const raw = di.rawIngredientObj || {};
          const ingObj = {
            id: di.ingredient_id || raw.id || di.id,
            name: di.name || raw.name || 'Ingrediente',
            unit: di.unit || raw.unit || 'g',
            calories: Number(di.calories ?? raw.calories ?? 0),
            protein: Number(di.protein ?? raw.protein ?? 0),
            carbs: Number(di.carbs ?? raw.carbs ?? 0),
            fats: Number(di.fats ?? raw.fats ?? 0),
            serving_size: Number(di.serving_size ?? raw.serving_size ?? 100),
            unit_weight_grams: Number(
              di.unit_weight_grams ?? raw.unit_weight_grams ?? (di.serving_size ?? 100)
            ),
          };
          const grams = getGramsForQuantity(ingObj, Number(di.quantity || 0), di.mode);
          const macros = calculateIngredientMacros(ingObj, Number(di.quantity || 0), di.mode);
          const displayQty = formatQuantity(Number(di.quantity || 0), di.unit || ingObj.unit, di.mode);
          return {
            nombre: ingObj.name,
            cantidad_display: displayQty,
            cantidad_original: Number(di.quantity || 0),
            unidad_original: di.unit || ingObj.unit || 'g',
            modo: di.mode || 'g',
            cantidad_g: Math.round(grams * 10) / 10,
            kcals: Math.round(macros.calories),
            proteinas_g: Math.round(macros.protein * 10) / 10,
            grasas_g: Math.round(macros.fat * 10) / 10,
            carbohidratos_g: Math.round(macros.carbs * 10) / 10,
          };
        });
      }

      if (storedIngs && storedIngs.length > 0) {
        return storedIngs;
      }

      return [
        {
          nombre: f.name,
          cantidad_display: this.formatQuantity(f.portion, f.unit),
          cantidad_original: Number(f.portion || 0),
          unidad_original: f.unit || 'g',
          modo: f.unit === 'g' || f.unit === 'ml' ? 'g' : 'portions',
          cantidad_g: Number(f.portion || 0),
          kcals: Number(f.kcal || 0),
          proteinas_g: Number(f.protein || 0),
          grasas_g: Number(f.fat || 0),
          carbohidratos_g: Number(f.carbs || 0),
        },
      ];
    });
  }

  // ==========================================
  // MÉTODOS DE HISTORIA Y COMPARTIR
  // ==========================================

  getStoryDateFormatted(date?: Date): string {
    const d = date || this.selectedDate();
    const dayName = new Intl.DateTimeFormat('es-ES', { weekday: 'short' }).format(d);
    const dayNum = d.getDate();
    const monthName = new Intl.DateTimeFormat('es-ES', { month: 'long' }).format(d);
    const cleanDay = dayName.replace('.', '');
    return `${cleanDay}, ${dayNum} de ${monthName}`;
  }

  async toDataUrl(url: string): Promise<string> {
    if (!url || url.startsWith('data:')) return url;
    const safe = await fetchImageAsDataUrl(url);
    return safe || url;
  }

  async openStoryShareModal(data: StoryShareData) {
    let ingredients = data.ingredients;
    if (!ingredients || ingredients.length === 0) {
      ingredients = [
        {
          nombre: data.dishName,
          cantidad_display: data.portionText || '1 porción',
          cantidad_original: 1,
          unidad_original: 'porción',
          modo: 'portions',
          cantidad_g: 100,
          kcals: data.kcal,
          proteinas_g: data.protein,
          grasas_g: data.fat,
          carbohidratos_g: data.carbs,
        },
      ];
    }

    this.storyData.set({ ...data, ingredients });
    this.showIngredientsInCard.set(false);
    this.cardScale.set(1);
    this.storyShareSuccess.set(null);
    this.isStoryModalOpen.set(true);

    if (data.photoUrls && data.photoUrls.length > 1) {
      Promise.all(data.photoUrls.map((u) => this.toDataUrl(u))).then((safeUrls) => {
        this.storyData.update((curr) => (curr ? { ...curr, photoUrls: safeUrls, photoUrl: safeUrls[0] } : null));
      });
    } else if (data.photoUrl && !data.photoUrl.startsWith('data:')) {
      const safeUrl = await this.toDataUrl(data.photoUrl);
      if (this.storyData()?.photoUrl === data.photoUrl) {
        this.storyData.update((curr) => (curr ? { ...curr, photoUrl: safeUrl } : null));
      }
    }

    if (this.athleteKin()?.team_logo_url) {
      fetchImageAsDataUrl(this.athleteKin()!.team_logo_url!).then((safeKinLogo) => {
        this.kinLogoDataUrl.set(safeKinLogo);
      });
    } else {
      this.kinLogoDataUrl.set(null);
    }
  }

  openStoryForFood(food: FoodItem, event?: Event) {
    if (event) event.stopPropagation();
    const rec = this.registeredRecords()[food.id];
    const photoUrl =
      rec?.foto_url ||
      food.coverImageUrl ||
      'https://images.unsplash.com/photo-1546069901-ba9599a7e63c?auto=format&fit=crop&w=800&q=80';

    // Buscar si otros alimentos de la misma comida se registraron con la misma foto (lote) o están logueados
    const curMealFoods = this.getFoodsForMeal(food.mealType);
    const siblingLogged = curMealFoods.filter((f) => {
      if (!f.isLogged) return false;
      const sRec = this.registeredRecords()[f.id];
      if (rec?.foto_url && sRec?.foto_url) {
        return sRec.foto_url === rec.foto_url;
      }
      return true;
    });

    const isMultiSibling = siblingLogged.length > 1;
    const formattedIngs = this.resolveIngredientsForFoodList(isMultiSibling ? siblingLogged : [food]);

    const dishName = isMultiSibling
      ? siblingLogged.map((f) => f.name).join(' + ')
      : (rec?.plato_estimado || food.name);
    const portionText = isMultiSibling ? `${siblingLogged.length} alimentos` : `${food.portion} ${food.unit}`;
    const totalKcal = isMultiSibling ? siblingLogged.reduce((sum, f) => sum + f.kcal, 0) : food.kcal;
    const totalP = isMultiSibling ? siblingLogged.reduce((sum, f) => sum + f.protein, 0) : food.protein;
    const totalC = isMultiSibling ? siblingLogged.reduce((sum, f) => sum + f.carbs, 0) : food.carbs;
    const totalG = isMultiSibling ? siblingLogged.reduce((sum, f) => sum + f.fat, 0) : food.fat;

    const siblingPhotos = Array.from(
      new Set(
        (isMultiSibling ? siblingLogged : [food])
          .map((f) => {
            const r = this.registeredRecords()[f.id];
            return r?.foto_url || f.coverImageUrl;
          })
          .filter((p): p is string => !!p && p.trim().length > 0)
      )
    );

    const dishes =
      isMultiSibling && siblingLogged.length > 1
        ? siblingLogged.map((f) => ({
          name: f.name,
          portionText: `${f.portion} ${f.unit}`,
          kcal: f.kcal,
        }))
        : undefined;

    this.openStoryShareModal({
      photoUrl: photoUrl || siblingPhotos[0] || 'https://images.unsplash.com/photo-1546069901-ba9599a7e63c?auto=format&fit=crop&w=800&q=80',
      photoUrls: siblingPhotos.length > 1 ? siblingPhotos : undefined,
      dateFormatted: this.getStoryDateFormatted(this.selectedDate()),
      mealTitle: translateMealType(this.mealDefinitions[food.mealType]?.title || food.mealType),
      dishName: dishName,
      emoji: food.emoji,
      portionText: portionText,
      kcal: totalKcal,
      protein: totalP,
      carbs: totalC,
      fat: totalG,
      ingredients: formattedIngs,
      dishId: food.dishItem?.id || food.id,
      dishes: dishes,
    });
  }

  // Compartir historia de toda la comida (con collage si hay múltiples fotos registradas)
  openStoryForMeal(mealType: MealType, event?: Event) {
    if (event) {
      event.stopPropagation();
    }
    const loggedFoods = this.getLoggedFoodsForMeal(mealType);
    if (loggedFoods.length === 0) return;

    // Recolectar fotos únicas registradas
    const photoUrls = Array.from(
      new Set(
        loggedFoods
          .map((f) => {
            const rec = this.registeredRecords()[f.id];
            return rec?.foto_url || f.coverImageUrl;
          })
          .filter((p): p is string => !!p && p.trim().length > 0)
      )
    );

    const totalKcal = loggedFoods.reduce((sum, f) => sum + f.kcal, 0);
    const totalP = loggedFoods.reduce((sum, f) => sum + f.protein, 0);
    const totalC = loggedFoods.reduce((sum, f) => sum + f.carbs, 0);
    const totalG = loggedFoods.reduce((sum, f) => sum + f.fat, 0);
    const dishName = loggedFoods.map((f) => f.name).join(' + ');
    const portionText =
      loggedFoods.length > 1
        ? `${loggedFoods.length} alimentos`
        : `${loggedFoods[0].portion} ${loggedFoods[0].unit}`;

    const allIngredients = this.resolveIngredientsForFoodList(loggedFoods);

    const fallbackPhoto =
      'https://images.unsplash.com/photo-1546069901-ba9599a7e63c?auto=format&fit=crop&w=800&q=80';

    const dishes = loggedFoods.map((f) => ({
      name: f.name,
      portionText: `${f.portion} ${f.unit}`,
      kcal: f.kcal,
    }));

    this.openStoryShareModal({
      photoUrl: photoUrls[0] || fallbackPhoto,
      photoUrls: photoUrls.length > 1 ? photoUrls : undefined,
      dateFormatted: this.getStoryDateFormatted(this.selectedDate()),
      mealTitle: translateMealType(this.mealDefinitions[mealType]?.title || mealType),
      dishName: dishName,
      emoji: loggedFoods[0]?.emoji || '🍲',
      portionText: portionText,
      kcal: totalKcal,
      protein: totalP,
      carbs: totalC,
      fat: totalG,
      ingredients: allIngredients,
      dishId: loggedFoods[0]?.dishItem?.id || loggedFoods[0]?.id,
      dishes: dishes.length > 1 ? dishes : undefined,
    });
  }

  // Abrir historia 9:16 resumen de las comidas del día (con collage y totales acumulados)
  openDailySummaryStory() {
    const loggedFoods = this.foodItems().filter((f) => f.isLogged);
    const targetFoods = loggedFoods.length > 0 ? loggedFoods : this.foodItems();

    // 1. Recolectar fotos únicas de las comidas del día
    const photos: string[] = [];
    for (const f of targetFoods) {
      const rec = this.registeredRecords()[f.id];
      const pic = rec?.foto_url || f.coverImageUrl;
      if (pic && pic.trim().length > 0 && !photos.includes(pic)) {
        photos.push(pic);
      }
    }

    // 2. Totales calculados de calorías y macros
    const hasLogged = loggedFoods.length > 0;
    const totalKcal = hasLogged
      ? Math.round(this.totalLoggedCalories())
      : Math.round(targetFoods.reduce((sum, f) => sum + f.kcal, 0));
    const totalP = hasLogged
      ? Math.round(this.totalLoggedProtein())
      : Math.round(targetFoods.reduce((sum, f) => sum + f.protein, 0));
    const totalC = hasLogged
      ? Math.round(this.totalLoggedCarbs())
      : Math.round(targetFoods.reduce((sum, f) => sum + f.carbs, 0));
    const totalG = hasLogged
      ? Math.round(this.totalLoggedFat())
      : Math.round(targetFoods.reduce((sum, f) => sum + f.fat, 0));

    // 3. Platos para desglose (ej: plantilla chef)
    const dishes = targetFoods.map((f) => ({
      name: f.name,
      portionText: `${f.portion} ${f.unit}`,
      kcal: f.kcal,
    }));

    const formattedIngs = this.resolveIngredientsForFoodList(targetFoods);
    const dateFormatted = this.getStoryDateFormatted(this.selectedDate());

    this.openStoryShareModal({
      photoUrl: photos[0] || '',
      photoUrls: photos.length > 1 ? photos : (photos.length === 1 ? [photos[0]] : undefined),
      dateFormatted: dateFormatted,
      mealTitle: 'Resumen Diario',
      dishName: 'Nutrición del Día',
      emoji: '🥗',
      portionText: `${targetFoods.length} alimentos`,
      kcal: totalKcal,
      protein: totalP,
      carbs: totalC,
      fat: totalG,
      ingredients: formattedIngs,
      dishes: dishes.length > 0 ? dishes : undefined,
    });
  }

  adjustCardScale(delta: number) {
    this.cardScale.update((s) => {
      const next = Math.round((s + delta) * 10) / 10;
      return Math.min(1.4, Math.max(0.7, next));
    });
  }

  resetCardScale() {
    this.cardScale.set(1);
  }

  async generateStoryBlob(): Promise<Blob | null> {
    const element = document.getElementById('storyCanvas');
    if (!element) return null;

    this.isGeneratingStory.set(true);
    try {
      // 1. Garantizar que todas las imágenes de fondo estén convertidas a data: URL en base64
      const curr = this.storyData();
      if (curr) {
        if (curr.photoUrls && curr.photoUrls.length > 1) {
          const needsConvert = curr.photoUrls.some((u) => !u.startsWith('data:'));
          if (needsConvert) {
            const safeUrls = await Promise.all(curr.photoUrls.map((u) => this.toDataUrl(u)));
            this.storyData.update((s) => (s ? { ...s, photoUrls: safeUrls, photoUrl: safeUrls[0] } : null));
          }
        } else if (curr.photoUrl && !curr.photoUrl.startsWith('data:')) {
          const safeUrl = await this.toDataUrl(curr.photoUrl);
          this.storyData.update((s) => (s ? { ...s, photoUrl: safeUrl } : null));
        }
      }

      if (this.athleteKin()?.team_logo_url && !this.kinLogoDataUrl()) {
        const safeKin = await fetchImageAsDataUrl(this.athleteKin()!.team_logo_url!);
        this.kinLogoDataUrl.set(safeKin);
      }

      // 2. Dar margen al ciclo de render de Angular para reflejar los base64 en el DOM
      await new Promise((r) => setTimeout(r, 100));

      // 3. Forzar decodificación en memoria de GPU de todas las imágenes presentes en el Canvas
      const imgs = Array.from(element.querySelectorAll('img'));
      await Promise.all(
        imgs.map(async (img) => {
          try {
            if (img.complete && img.naturalWidth > 0) {
              await img.decode();
            } else {
              await new Promise<void>((res) => {
                img.onload = () => img.decode().then(() => res()).catch(() => res());
                img.onerror = () => res();
                setTimeout(() => res(), 1200);
              });
            }
          } catch { }
        })
      );

      const dataUrl = await captureStoryNodeAsPng(element, {
        pixelRatio: 2,
        backgroundColor: '#000000',
      });
      const res = await fetch(dataUrl);
      return await res.blob();
    } catch (err) {
      console.error('Error generating story image with html-to-image:', err);
      return null;
    } finally {
      this.isGeneratingStory.set(false);
    }
  }

  async saveStoryToGallery() {
    this.storyShareSuccess.set('Preparando descarga...');
    const blob = await this.generateStoryBlob();
    if (!blob) {
      this.storyShareSuccess.set('Error al generar la imagen.');
      setTimeout(() => this.storyShareSuccess.set(null), 3500);
      return;
    }

    const filename = `awakin-comida-${Date.now()}.png`;

    // 1. Descarga directa en navegador (100% confiable en PC, Android y navegadores)
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    }, 1000);

    // 2. Si es dispositivo móvil y soporta compartir archivos, ofrecerlo para guardar en carrete
    const isMobile = /iPhone|iPad|iPod|Android/i.test(navigator.userAgent);
    const file = new File([blob], filename, { type: 'image/png' });
    if (isMobile && navigator.canShare && navigator.canShare({ files: [file] })) {
      try {
        await navigator.share({
          files: [file],
          title: 'Mi Comida Awakin',
        });
      } catch (e: any) {
        if (e.name === 'AbortError') return;
      }
    }

    this.storyShareSuccess.set('¡Imagen descargada con éxito!');
    setTimeout(() => this.storyShareSuccess.set(null), 3500);
  }

  openSocialFeedModalWithBlob(blob: Blob) {
    if (this.feedPostPreviewUrl()) {
      URL.revokeObjectURL(this.feedPostPreviewUrl()!);
    }
    this.feedPostPreviewBlob.set(blob);
    this.feedPostPreviewUrl.set(URL.createObjectURL(blob));
    const data = this.storyData();
    const mealTitle = translateMealType(data?.mealTitle);
    const defaultCaption = `🍽️ ${mealTitle}: ${data?.dishName || 'Platillo'} (${data?.kcal || 0} kcal · ${data?.protein || 0}P ${data?.carbs || 0}C ${data?.fat || 0}G)`;
    this.feedPostCaption.set(defaultCaption);
    this.feedPostError.set(null);
    this.isStoryModalOpen.set(false);
    this.isShareFeedModalOpen.set(true);
  }

  async openSocialFeedModal() {
    this.isGeneratingStory.set(true);
    this.storyShareSuccess.set('Preparando publicación...');
    try {
      const blob = await this.generateStoryBlob();
      if (!blob) {
        this.storyShareSuccess.set('Error preparando la imagen.');
        setTimeout(() => this.storyShareSuccess.set(null), 3500);
        return;
      }

      this.feedPostPreviewBlob.set(blob);
      if (this.feedPostPreviewUrl()) {
        URL.revokeObjectURL(this.feedPostPreviewUrl()!);
      }
      this.feedPostPreviewUrl.set(URL.createObjectURL(blob));

      const data = this.storyData();
      const mealTitle = translateMealType(data?.mealTitle);
      const defaultCaption = `🍽️ ${mealTitle}: ${data?.dishName || 'Platillo'} (${data?.kcal || 0} kcal · ${data?.protein || 0}P ${data?.carbs || 0}C ${data?.fat || 0}G)`;
      this.feedPostCaption.set(defaultCaption);
      this.feedPostError.set(null);
      this.storyShareSuccess.set(null);
      this.isShareFeedModalOpen.set(true);
    } finally {
      this.isGeneratingStory.set(false);
    }
  }

  async confirmPublishFeed() {
    const athleteId = this.currentAthleteId();
    const blob = this.feedPostPreviewBlob();
    if (!athleteId || !blob || this.isPublishingFeed()) return;

    this.feedPostError.set(null);
    if (!this.athleteService.canCreatePostToday()) {
      this.feedPostError.set(
        `Has alcanzado el límite diario de ${this.athleteService.dailyPostLimit} publicaciones por día.`
      );
      return;
    }

    this.isPublishingFeed.set(true);
    try {
      const filename = `story_feed_${Date.now()}.png`;
      const uploadRes = await this.athleteService.uploadMedia(blob, 'feed_posts', filename).toPromise();
      const mediaUrl = uploadRes?.public_url || this.storyData()?.photoUrl || '';

      const caption = this.feedPostCaption()?.trim() || '';
      await this.athleteService
        .createPost(athleteId, {
          media_url: mediaUrl,
          caption: caption,
          module_source: 'intake',
          related_intake_dish_id: this.storyData()?.dishId || undefined,
        })
        .toPromise();

      this.isShareFeedModalOpen.set(false);
      this.storyShareSuccess.set('¡Publicado con éxito en tu Feed de Awakin!');
      setTimeout(() => this.storyShareSuccess.set(null), 4000);
    } catch (err: any) {
      console.error('Error publicando en feed de Awakin:', err);
      const detail = err?.error?.detail || 'Error al publicar en el feed.';
      this.feedPostError.set(detail);
      this.storyShareSuccess.set(detail);
      setTimeout(() => this.storyShareSuccess.set(null), 4000);
    } finally {
      this.isPublishingFeed.set(false);
    }
  }

  async shareStoryWhatsApp() {
    const blob = await this.generateStoryBlob();
    const data = this.storyData();
    const mealTitle = translateMealType(data?.mealTitle);
    const text = `🍽️ Mi comida en Awakin Protocol:\n${mealTitle}: ${data?.dishName}\n🔥 ${data?.kcal} kcal | ${data?.protein}g P | ${data?.carbs}g C | ${data?.fat}g G`;

    if (blob && navigator.canShare) {
      const file = new File([blob], 'comida-awakin.png', { type: 'image/png' });
      if (navigator.canShare({ files: [file] })) {
        try {
          await navigator.share({
            files: [file],
            title: 'Awakin Protocol',
            text: text,
          });
          return;
        } catch (e: any) {
          if (e.name === 'AbortError') return;
        }
      }
    }

    const url = `https://api.whatsapp.com/send?text=${encodeURIComponent(text)}`;
    window.open(url, '_blank');
  }

  async shareStoryNative(type?: string) {
    const blob = await this.generateStoryBlob();
    if (!blob) return;

    const file = new File([blob], 'historia-awakin.png', { type: 'image/png' });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try {
        await navigator.share({
          files: [file],
          title: 'Historia Awakin',
          text: `Awakin Protocol - ${this.storyData()?.dishName}`,
        });
      } catch (e: any) {
        if (e.name === 'AbortError') return;
      }
    } else {
      await this.saveStoryToGallery();
    }
  }

  @ViewChild(WeekCalendarHeaderComponent) calendar!: WeekCalendarHeaderComponent;
  updateLabel(label: string) {
    this.currentLabel.set(label);
  }

  handleTopBtnAction() {
    // 1. Ejecutamos la acción interna del hijo (Volver a hoy)
    this.calendar.goToToday();
    console.log('El padre controla esta acción para:', this.currentLabel());
    // Aquí podrías abrir el calendario de PrimeNG, cambiar de vista, etc.
  }

  toggleCalendarViewMode() {
    this.calendar.toggleViewMode(); // Ejecuta el cambio en el hijo
  }

  ngOnInit() {
    this.generateCurrentWeek(); // <--- Generar fechas reales al iniciar
    this.initChart();
    this.intakeService.loadCatalogIngredients().subscribe();

    const athleteId = this.currentAthleteId();
    if (athleteId) {
      // Revalidación silenciosa en background sin bloquear la interfaz
      this.athleteService.loadAthleteProfile(athleteId);
      if (this.intakeService.availableMenus().length === 0) {
        this.intakeService.loadAvailableMenus(athleteId).subscribe();
      }
      if (this.intakeService.weeklyPlans().length === 0) {
        this.startLoading();
        this.intakeService.loadWeeklyPlansForAthlete(athleteId).subscribe({
          next: () => this.stopLoading(2000),
          error: () => this.stopLoading(2000),
        });
      } else {
        this.stopLoading(2000);
      }
    } else {
      this.athleteService.loadInitialAthletes();
      this.stopLoading(2000);
    }
  }


  // Lógica para generar la semana actual real
  generateCurrentWeek() {
    const today = new Date(); // Fecha real del sistema
    const currentDay = today.getDay(); // 0 (Domingo) a 6 (Sábado)

    // Calcular la diferencia para llegar al Lunes (considerando Domingo como día 7 para el cálculo)
    const diff = currentDay === 0 ? 6 : currentDay - 1;

    const monday = new Date(today);
    monday.setDate(today.getDate() - diff); // Restamos días para volver al Lunes

    const days: CalendarDay[] = [];
    const dayNames = ['L', 'M', 'M', 'J', 'V', 'S', 'D'];

    for (let i = 0; i < 7; i++) {
      const d = new Date(monday);
      d.setDate(monday.getDate() + i);

      // Comparamos sin hora para saber si es "HOY"
      const isToday = d.toDateString() === today.toDateString();

      days.push({
        date: d.getDate(), // Número del día (ej: 15)
        dayName: dayNames[i],
        fullDate: d, // Guardamos la fecha completa para futuras comparaciones o usos
        // Lógica simulada de estado (esto vendría de BD)
        status: isToday ? 'none' : i < 4 ? 'none' : 'future',
      });
    }
    this.weekDays.set(days);
  }

  initChart() {
    const documentStyle = getComputedStyle(document.documentElement);
    const colorSun = documentStyle.getPropertyValue('--color-awakin-sun') || '#FE970A';
    const colorIntake = documentStyle.getPropertyValue('--color-module-intake') || '#3E9F31';
    const colorAvatar = documentStyle.getPropertyValue('--color-module-avatar') || '#C0392B';

    this.macroData = {
      labels: ['Proteína', 'Carbohidratos', 'Grasas'],
      datasets: [
        {
          data: [120, 210, 45],
          backgroundColor: [colorIntake, colorSun, colorAvatar],
          hoverBackgroundColor: [colorIntake, colorSun, colorAvatar],
          borderWidth: 5,
          borderRadius: 4,
          cutout: '60%',
        },
      ],
    };

    this.macroOptions = {
      plugins: { legend: { display: false }, tooltip: { enabled: false } },
      responsive: true,
      maintainAspectRatio: false,
      animation: { animateScale: true, animateRotate: true },
    };
  }

  handleDaySelect(selectedDay: CalendarDay) {
    // Al seleccionar, marcamos visualmente
    // this.weekDays.update(days => days.map(d => ({
    //   ...d,
    //   isToday: d.date === selectedDay.date // Truco visual: hacemos que el seleccionado se comporte como "hoy" para el estilo
    // })));
    this.selectedDay.set(selectedDay);
  }

  handleMonthView() {
    console.log('Abrir calendario completo');
  }

  // Lógica para marcar/desmarcar alimento consumido en mock frontend
  toggleFoodLog(item: FoodItem) {
    if (!this.canLogForSelectedDate()) {
      return;
    }
    const key = this.getLogKey(item.id);
    this.loggedFoodMap.update((map) => ({
      ...map,
      [key]: !map[key],
    }));
  }

  // 1. Opciones de ingesta (Protocolo de Categorías)
  mealCategories = ['Desayuno', 'Almuerzo', 'Merienda', 'Cena'];

  // 2. Control del menú activo
  openMenuId = signal<string | null>(null);

  // 3. Método para abrir/cerrar el menú
  toggleCategoryMenu(foodId: string, event: Event) {
    event.stopPropagation(); // Evitamos que el click afecte a elementos padre
    this.openMenuId.update((current) => (current === foodId ? null : foodId));
  }

  // 4. Método para aplicar el cambio
  changeCategory(foodId: string, newCategory: string, event: Event) {
    event.stopPropagation();
    this.additionalMockFoods.update((items) =>
      items.map((item) => (item.id === foodId ? { ...item, category: newCategory } : item)),
    );
    this.openMenuId.set(null); // Cerramos el menú tras elegir
  }
}
