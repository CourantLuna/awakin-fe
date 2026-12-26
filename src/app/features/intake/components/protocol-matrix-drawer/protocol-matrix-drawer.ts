import { Component, input, model, signal, output, computed, inject, effect, untracked } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { MenuPlan, WeeklyTemplate, DayAssignment, DishItem, DishIngredient, LooseIngredientItem } from '../../models/intake.models';
import { PrimeNGModule } from '../../../../shared/prime-ng.module';
import { SelectModule } from 'primeng/select';
import { PopoverModule } from 'primeng/popover';
import { IntakeService } from '../../../../core/services/intake.service';
import { AthleteService } from '../../../../core/services/athlete.service';
import { ThemeService } from '../../../../core/services/theme.service';
import { RecipeImageCacheService, RecipeImagePipe } from '../../../../core/services/recipe-image-cache.service';
import { OnboardingService } from '../../../../core/services/onboarding.service';
import { firstValueFrom } from 'rxjs';
import {
  applyOptimizationToDish,
  calculateLooseIngredientMacros,
  formatQuantity,
  getGramsForQuantity,
  toFraction,
} from '../../../../core/helpers/nutrition-optimizer';
import { exportWeeklyMenusPdf, exportWeeklyScheduleTablePdf } from '../../../../core/helpers/weekly-plan-pdf.helper';
import { RecipeDetailsModal } from '../recipe-details-modal/recipe-details-modal';
import { MealPrepBaseIngredient, MealPrepSource } from '../meal-prep-calculator-modal/meal-prep-calculator-modal.component';

@Component({
  selector: 'app-protocol-matrix-drawer',
  standalone: true,
  imports: [CommonModule, FormsModule, PrimeNGModule, SelectModule, PopoverModule, RecipeDetailsModal, RecipeImagePipe],
  templateUrl: './protocol-matrix-drawer.html',
  styleUrl: './protocol-matrix-drawer.css',
})
export class ProtocolMatrixDrawer {
  private intakeService = inject(IntakeService);
  private athleteService = inject(AthleteService);
  private themeService = inject(ThemeService);
  private recipeImageCache = inject(RecipeImageCacheService);
  private onboardingService = inject(OnboardingService);

  isOpen = model<boolean>(false);
  athleteId = input<string | null>(null);

  // Controla cuál es el plan que rige la semana actual
  activeTemplateId = input<string | null>(null);

  maxTemplates = input<number>(5);

  weeklyTemplates = model<WeeklyTemplate[]>([]);

  availableMenus = input<MenuPlan[]>([]);
  onOpenShoppingList = output<DishItem | { weeklyPlanId: string } | void>();
  onRegisterMeal = output<{ mealType: string; dishes: DishItem[]; looseIngredients: LooseIngredientItem[] }>();
  onOpenMealPrep = output<MealPrepSource>();
  onSavePlan = output<WeeklyTemplate[]>();

  isSaving = signal<boolean>(false);
  isExportingPdf = signal<string | null>(null);
  expandedPlanIds = signal<string[]>([]);
  openDropdownKey = signal<string | null>(null);
  viewMode = signal<'week' | 'day'>('week');
  prefsModalOpen = signal<boolean>(false);
  prefsLoading = signal<boolean>(false);
  athleteOnboarding = signal<any | null>(null);
  preferredDietLabel = signal<string | null>(null);
  canAddMore = computed(() => this.weeklyTemplates().length < this.maxTemplates());

  activeKin = computed(() => this.themeService.activeKin());

  activePlan = computed<WeeklyTemplate | null>(() => {
    const plans = this.weeklyTemplates();
    if (!plans || plans.length === 0) return null;
    const activeId = this.activeTemplateId();
    return (
      plans.find((p) => this.isPlanRunningThisWeek(p)) ||
      (activeId ? plans.find((p) => p.id === activeId) : undefined) ||
      plans.find((p) => p.isActive) ||
      plans[0]
    );
  });

  dailyTarget = computed<{ kcal: number; protein_g: number; carbs_g: number; fats_g: number } | null>(() => {
    const proto = this.athleteService.currentNutritionProtocol();
    if (!proto || !proto.goal_kcal) return null;
    return {
      kcal: Math.round(Number(proto.goal_kcal || 0)),
      protein_g: Math.round(Number(proto.protein_target_g || 0)),
      carbs_g: Math.round(Number(proto.carbs_target_g || 0)),
      fats_g: Math.round(Number(proto.fats_target_g || 0)),
    };
  });

  planAverageMacros = computed<{ kcal: number; protein: number; carbs: number; fats: number; daysCount: number } | null>(() => {
    const plan = this.activePlan();
    if (!plan || !plan.assignments?.length) return null;
    let sumKcal = 0;
    let sumP = 0;
    let sumC = 0;
    let sumF = 0;
    let count = 0;
    for (const day of plan.assignments) {
      const m = this.getAssignedMenu(day);
      if (!m) continue;
      const macros = this.getMenuMacros(m);
      if (macros.calories <= 0 && macros.protein <= 0 && macros.carbs <= 0 && macros.fats <= 0) continue;
      sumKcal += macros.calories;
      sumP += macros.protein;
      sumC += macros.carbs;
      sumF += macros.fats;
      count++;
    }
    if (count === 0) return null;
    return {
      kcal: Math.round(sumKcal / count),
      protein: Math.round(sumP / count),
      carbs: Math.round(sumC / count),
      fats: Math.round(sumF / count),
      daysCount: count,
    };
  });

  constructor() {
    effect(() => {
      const open = this.isOpen();
      const plans = this.weeklyTemplates();
      const activeId = this.activeTemplateId();
      if (!plans || plans.length === 0) {
        untracked(() => this.expandedPlanIds.set([]));
        return;
      }
      if (open || untracked(() => this.expandedPlanIds().length === 0)) {
        const running =
          plans.find((p) => this.isPlanRunningThisWeek(p)) ||
          (activeId ? plans.find((p) => p.id === activeId) : undefined) ||
          plans.find((p) => p.isActive) ||
          plans[0];
        untracked(() => {
          this.expandedPlanIds.set(running ? [running.id] : []);
          if (open) {
            this.viewMode.set('week');
            void this.loadAthleteOnboarding();
          }
        });
      }
    });
  }

  openPreferencesModal(): void {
    this.prefsModalOpen.set(true);
    if (!this.athleteOnboarding()) {
      void this.loadAthleteOnboarding();
    }
  }

  private async loadAthleteOnboarding(): Promise<void> {
    const athId = this.athleteId() || this.athleteService.currentAthlete()?.id;
    if (!athId) return;
    this.prefsLoading.set(true);
    try {
      const res: any = await firstValueFrom(this.onboardingService.getPrefill(athId));
      const ob = res?.onboarding || res?.data || res;
      if (ob && typeof ob === 'object') {
        this.athleteOnboarding.set(ob);
        if (ob.diet_type_id) {
          try {
            const diets = await firstValueFrom(this.onboardingService.getDietTypes());
            const found = (diets || []).find((d) => String(d.id) === String(ob.diet_type_id));
            this.preferredDietLabel.set(found?.name || null);
          } catch {
            this.preferredDietLabel.set(null);
          }
        } else {
          this.preferredDietLabel.set(ob.preferred_diet || null);
        }
      }
    } catch {
      // Silencioso si no hay preferencias o conexión
    } finally {
      this.prefsLoading.set(false);
    }
  }

  openDayView(planId: string, dayIdx: number): void {
    this.setDayIndex(planId, dayIdx);
    this.viewMode.set('day');
  }

  getMenuVarietyLabel(pref?: string | null): string {
    const val = String(pref || '').toUpperCase().trim();
    if (val === 'PLAN_1_MENU' || val === 'ONE_MENU' || val === 'SINGLE' || val === '1_MENU') {
      return 'Plan de 1 menú: Repetir 1 menú para toda la semana';
    }
    if (val === 'PLAN_2_MENUS' || val === 'TWO_MENUS' || val === '2_MENUS') {
      return 'Plan de 2 menús alternados';
    }
    if (val === 'PLAN_3_MENUS' || val === 'THREE_MENUS' || val === '3_MENUS') {
      return 'Plan de 3 menús variados';
    }
    if (val === 'HIGH_VARIETY' || val === 'ALL_DIFFERENT' || val === 'DAILY') {
      return 'Alta variedad: menú diferente cada día';
    }
    return pref || 'No especificada';
  }

  getMenuCoverUrls(menu: MenuPlan | null | undefined): string[] {
    if (!menu) return [];
    const urls: string[] = [];
    const seen = new Set<string>();
    const add = (raw?: string | null, dishId?: string) => {
      if (!raw) return;
      const resolved = this.recipeImageCache.getUrl(raw, dishId) || raw;
      if (resolved && !seen.has(resolved)) {
        seen.add(resolved);
        urls.push(resolved);
      }
    };
    for (const dish of menu.dishes || []) {
      const dAny: any = dish;
      add(dish.coverImageUrl || dAny.cover_image_url, dish.dishId);
    }
    for (const li of menu.looseIngredients || []) {
      const liAny: any = li;
      add(li.photo_urls?.[0] || liAny.photo_url || liAny.image_url);
    }
    return urls.slice(0, 4);
  }

  getMenuMacros(menu: MenuPlan | null | undefined): { calories: number; protein: number; carbs: number; fats: number } {
    if (!menu) return { calories: 0, protein: 0, carbs: 0, fats: 0 };
    let calories = 0;
    let protein = 0;
    let carbs = 0;
    let fats = 0;
    let hasItems = false;

    for (const rawDish of menu.dishes || []) {
      hasItems = true;
      const dish =
        rawDish.isOptimizerActive && rawDish.optimizerTargets
          ? applyOptimizationToDish(rawDish)
          : rawDish;
      const dAny: any = dish;
      calories += Number(dAny.totalCalories ?? dAny.total_calories ?? dAny.calories ?? 0);
      protein += Number(dAny.totalProtein ?? dAny.total_protein ?? dAny.protein ?? 0);
      carbs += Number(dAny.totalCarbs ?? dAny.total_carbs ?? dAny.carbs ?? 0);
      fats += Number(dAny.totalFats ?? dAny.total_fats ?? dAny.fats ?? 0);
    }

    for (const li of menu.looseIngredients || []) {
      hasItems = true;
      const m = calculateLooseIngredientMacros(li);
      calories += Number(m.calories || 0);
      protein += Number(m.protein || 0);
      carbs += Number(m.carbs || 0);
      fats += Number(m.fat || 0);
    }

    if (!hasItems) {
      return {
        calories: Math.round(Number(menu.kcal || 0)),
        protein: Math.round(Number((menu as any).protein || 0)),
        carbs: Math.round(Number((menu as any).carbs || 0)),
        fats: Math.round(Number((menu as any).fats || 0)),
      };
    }

    return {
      calories: Math.round(calories),
      protein: Math.round(protein),
      carbs: Math.round(carbs),
      fats: Math.round(fats),
    };
  }

  registerMealFromPlan(mealType: string, dishes: DishItem[], looseIngredients: LooseIngredientItem[]): void {
    this.onRegisterMeal.emit({
      mealType,
      dishes: dishes || [],
      looseIngredients: looseIngredients || [],
    });
  }

  private extractIngredientsFromItems(
    dishes: DishItem[],
    loose: LooseIngredientItem[]
  ): {
    ingredients: MealPrepBaseIngredient[];
    instructions: string[];
    photoItems: Array<{ url: string; label?: string }>;
    kcal: number;
    protein: number;
    carbs: number;
    fat: number;
  } {
    const ingredients: MealPrepBaseIngredient[] = [];
    const instructions: string[] = [];
    const photoItems: Array<{ url: string; label?: string }> = [];
    const seenPhotos = new Set<string>();
    let kcal = 0;
    let protein = 0;
    let carbs = 0;
    let fat = 0;

    for (const rawDish of dishes || []) {
      const dish =
        rawDish.isOptimizerActive && rawDish.optimizerTargets
          ? applyOptimizationToDish(rawDish)
          : rawDish;
      const dAny: any = dish;
      const rawImg = dish.coverImageUrl || dAny.cover_image_url || '';
      if (rawImg) {
        const resolvedUrl = this.recipeImageCache.getUrl(rawImg, dish.dishId);
        if (resolvedUrl && !seenPhotos.has(resolvedUrl)) {
          seenPhotos.add(resolvedUrl);
          photoItems.push({ url: resolvedUrl, label: dish.name });
        }
      }
      kcal += Number(dAny.totalCalories ?? dAny.total_calories ?? dAny.calories ?? 0);
      protein += Number(dAny.totalProtein ?? dAny.total_protein ?? dAny.protein ?? 0);
      carbs += Number(dAny.totalCarbs ?? dAny.total_carbs ?? dAny.carbs ?? 0);
      fat += Number(dAny.totalFats ?? dAny.total_fats ?? dAny.fats ?? 0);

      for (const di of dish.ingredients || []) {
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
            unit_weight_grams:
              (di.unit_weight_grams ?? raw.unit_weight_grams) != null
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
          sourceRecipe: dish.name || 'Receta',
          sourceMealType: (this as any).mealTitles?.[dish.mealType || ''] || dish.mealType || undefined,
        });
      }
      if (Array.isArray(dish.instructions)) {
        instructions.push(...dish.instructions);
      }
    }

    for (const ing of loose || []) {
      const ingAny: any = ing;
      const raw: any = ingAny.rawIngredientObj || ingAny;
      const qty = Number(ing.quantity || 0);
      const mode: 'g' | 'portions' = ing.mode === 'portions' ? 'portions' : 'g';
      const lm = calculateLooseIngredientMacros(ing);
      kcal += Number(lm.calories || 0);
      protein += Number(lm.protein || 0);
      carbs += Number(lm.carbs || 0);
      fat += Number(lm.fat || 0);

      const grams = getGramsForQuantity(
        {
          id: ing.ingredientId || ing.id || '',
          name: ing.name || raw.name || 'Ingrediente',
          protein: Number(raw.protein ?? 0),
          carbs: Number(raw.carbs ?? 0),
          fats: Number(raw.fats ?? 0),
          calories: Number(raw.calories ?? 0),
          unit: ing.unit || raw.unit || 'g',
          serving_size: Number(raw.serving_size ?? 100),
          unit_weight_grams: raw.unit_weight_grams != null ? Number(raw.unit_weight_grams) : undefined,
        },
        qty,
        mode
      );
      ingredients.push({
        name: ing.name || raw.name || 'Ingrediente',
        gramsPerDay: Math.max(0, grams),
        quantityPerDay: qty,
        unit: ing.unit || raw.unit || 'g',
        mode,
        sourceRecipe: ing.name || raw.name || 'Ingrediente',
        sourceMealType: (this as any).mealTitles?.[ing.mealType || ''] || ing.mealType || undefined,
      });
      const ingImg = raw.image_url || raw.cover_image_url || '';
      if (ingImg && !seenPhotos.has(ingImg)) {
        seenPhotos.add(ingImg);
        photoItems.push({ url: ingImg, label: ing.name || raw.name });
      }
    }

    return { ingredients, instructions, photoItems, kcal, protein, carbs, fat };
  }

  openMealPrepForMeal(
    mType: string,
    dishes: DishItem[],
    loose: LooseIngredientItem[],
    dayName: string
  ): void {
    const ext = this.extractIngredientsFromItems(dishes, loose);
    if (ext.ingredients.length === 0) return;
    const mealLabel = (this as any).mealTitles?.[mType] || mType;
    this.onOpenMealPrep.emit({
      title: `${mealLabel} · ${dayName}`,
      subtitle: 'Desde Plan Nutricional (comida individual)',
      kcalPerDay: Math.round(ext.kcal),
      proteinPerDay: Math.round(ext.protein),
      carbsPerDay: Math.round(ext.carbs),
      fatPerDay: Math.round(ext.fat),
      defaultDays: 4,
      ingredients: ext.ingredients,
      instructions: ext.instructions,
      photoItems: ext.photoItems,
    });
  }

  openMealPrepForDay(assignedMenu: MenuPlan, dayName: string): void {
    const ext = this.extractIngredientsFromItems(
      assignedMenu.dishes || [],
      assignedMenu.looseIngredients || []
    );
    if (ext.ingredients.length === 0) return;
    const photos =
      ext.photoItems.length > 0
        ? ext.photoItems
        : assignedMenu.coverImageUrl
          ? [{ url: this.recipeImageCache.getUrl(assignedMenu.coverImageUrl), label: assignedMenu.name }]
          : [];
    this.onOpenMealPrep.emit({
      title: `Día completo · ${dayName}`,
      subtitle: assignedMenu.name || 'Todas las comidas del día',
      kcalPerDay: Math.round(ext.kcal || Number(assignedMenu.kcal || 0)),
      proteinPerDay: Math.round(ext.protein),
      carbsPerDay: Math.round(ext.carbs),
      fatPerDay: Math.round(ext.fat),
      defaultDays: 4,
      ingredients: ext.ingredients,
      instructions: ext.instructions,
      photoItems: photos,
    });
  }

  openMealPrepForWeek(plan: WeeklyTemplate, event?: Event): void {
    if (event) event.stopPropagation();
    const menus = this.availableMenus();
    const dayShorts = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];
    const allIngredients: MealPrepBaseIngredient[] = [];
    const allPhotos: Array<{ url: string; label?: string; sourceDay?: number }> = [];
    const availableDays: Array<{ day: number; label: string; short: string; kcal?: number; protein?: number; carbs?: number; fat?: number }> = [];
    let totalKcal = 0;
    let totalProtein = 0;
    let totalCarbs = 0;
    let totalFat = 0;

    (plan.assignments || []).forEach((assignment, idx) => {
      if (!assignment?.menuId) return;
      const menu = menus.find((m) => m.id === assignment.menuId);
      if (!menu) return;
      const dayNum = idx + 1;
      const ext = this.extractIngredientsFromItems(menu.dishes || [], menu.looseIngredients || []);
      const dayKcal = Math.round(ext.kcal || Number(menu.kcal || 0));
      totalKcal += dayKcal;
      totalProtein += ext.protein;
      totalCarbs += ext.carbs;
      totalFat += ext.fat;

      availableDays.push({
        day: dayNum,
        label: this.dayNamesFull[idx] || `Día ${dayNum}`,
        short: dayShorts[idx] || `D${dayNum}`,
        kcal: dayKcal,
        protein: Math.round(ext.protein),
        carbs: Math.round(ext.carbs),
        fat: Math.round(ext.fat),
      });

      for (const ing of ext.ingredients) {
        allIngredients.push({ ...ing, sourceDay: dayNum });
      }
      for (const ph of ext.photoItems) {
        allPhotos.push({ ...ph, sourceDay: dayNum });
      }
    });

    if (allIngredients.length === 0) return;
    const daysWithMenu = availableDays.length;

    this.onOpenMealPrep.emit({
      title: `Semana completa · ${plan.name || 'Plan Semanal'}`,
      subtitle: `${daysWithMenu} día(s) del plan sumados en un solo lote`,
      kcalPerDay: daysWithMenu > 0 ? Math.round(totalKcal / daysWithMenu) : Math.round(totalKcal),
      proteinPerDay: daysWithMenu > 0 ? Math.round(totalProtein / daysWithMenu) : Math.round(totalProtein),
      carbsPerDay: daysWithMenu > 0 ? Math.round(totalCarbs / daysWithMenu) : Math.round(totalCarbs),
      fatPerDay: daysWithMenu > 0 ? Math.round(totalFat / daysWithMenu) : Math.round(totalFat),
      defaultDays: 1,
      isWeeklyBatch: true,
      ingredients: allIngredients,
      photoItems: allPhotos,
      availableDays: availableDays.length > 1 ? availableDays : undefined,
    });
  }

  private getKinBranding() {
    const kin = this.themeService.activeKin() || this.athleteService.currentAthlete()?.kin;
    return {
      kinName: kin?.team_name || null,
      kinLogoUrl: kin?.team_logo_url || null,
      primaryColor: this.themeService.kinPrimaryColor(),
      secondaryColor: this.themeService.kinSecondaryColor(),
    };
  }

  async exportMenusPdf(plan: WeeklyTemplate, event?: Event) {
    if (event) event.stopPropagation();
    if (this.isExportingPdf()) return;
    this.isExportingPdf.set(`menus_${plan.id}`);
    try {
      await exportWeeklyMenusPdf(plan, this.availableMenus(), this.getKinBranding());
    } finally {
      this.isExportingPdf.set(null);
    }
  }

  async exportScheduleTablePdf(plan: WeeklyTemplate, event?: Event) {
    if (event) event.stopPropagation();
    if (this.isExportingPdf()) return;
    this.isExportingPdf.set(`table_${plan.id}`);
    try {
      await exportWeeklyScheduleTablePdf(plan, this.availableMenus(), this.getKinBranding());
    } finally {
      this.isExportingPdf.set(null);
    }
  }
  isInstructor = computed(() => {
    const roles = this.athleteService.currentAthlete()?.roles;
    return Array.isArray(roles) && roles.some((r) => String(r).toUpperCase().trim() === 'INSTRUCTOR');
  });

  // Catálogo filtrado: solo menús asignados en la semana/planes Y aquellos creados por el atleta logueado
  catalogMenus = computed(() => {
    const athleteId = this.athleteId();
    const allMenus = this.availableMenus();
    const templates = this.weeklyTemplates();

    const assignedMenuIds = new Set<string>();
    for (const t of templates) {
      for (const a of t.assignments) {
        if (a.menuId) assignedMenuIds.add(a.menuId);
      }
    }

    return allMenus.filter((m) => {
      const isAssigned = assignedMenuIds.has(m.id);
      const isCreatedByAthlete = Boolean(
        athleteId && (m.createdBy === athleteId || m.athleteId === athleteId)
      );
      return isAssigned || isCreatedByAthlete;
    });
  });

  isMenuFromCoach(menu: MenuPlan): boolean {
    const athleteId = this.athleteId();
    if (!athleteId) return true;
    return !(menu.createdBy === athleteId || menu.athleteId === athleteId);
  }

  isMenuSelectedForActiveDay(menuId: string, planId: string | null): boolean {
    if (!planId) return false;
    const plan = this.weeklyTemplates().find((p) => p.id === planId);
    if (!plan) return false;
    const dayIdx = this.getDayIndex(planId);
    return plan.assignments[dayIdx]?.menuId === menuId;
  }

  duplicateMenu(menu: MenuPlan, event?: Event) {
    if (event) event.stopPropagation();
    this.intakeService.duplicateMenu(menu).subscribe();
  }

  assignMenuToCurrentDay(menuId: string, event?: Event) {
    if (event) event.stopPropagation();
    const activeId = this.activeTemplateId();
    if (!activeId) return;
    const plan = this.weeklyTemplates().find((p) => p.id === activeId);
    if (!plan || plan.isFromCoach) return;
    const dayIdx = this.getDayIndex(activeId);
    this.assignMenuToDay(activeId, dayIdx, menuId);
  }

  getMenuDishImages(menu: MenuPlan): string[] {
    if (!menu.dishes || menu.dishes.length === 0) {
      return menu.coverImageUrl
        ? [this.recipeImageCache.getUrl(menu.coverImageUrl)]
        : ['https://images.unsplash.com/photo-1490645935967-10de6ba17061?auto=format&fit=crop&q=80'];
    }
    const imgs = menu.dishes
      .map((d) => (d.coverImageUrl ? this.recipeImageCache.getUrl(d.coverImageUrl, d.dishId) : null))
      .filter((img): img is string => Boolean(img));
    return imgs.length > 0
      ? imgs
      : (menu.coverImageUrl
          ? [this.recipeImageCache.getUrl(menu.coverImageUrl)]
          : ['https://images.unsplash.com/photo-1490645935967-10de6ba17061?auto=format&fit=crop&q=80']);
  }

  // Navegación de días en el carrusel (índice 0 a 6 por plan)
  activeDayIndex = signal<Record<string, number>>({});

  readonly dayNamesFull = [
    'Lunes',
    'Martes',
    'Miércoles',
    'Jueves',
    'Viernes',
    'Sábado',
    'Domingo',
  ];

  // Orden y títulos de tipos de comida
  readonly mealOrder = [
    'BREAKFAST',
    'SNACK_AM',
    'LUNCH',
    'SNACK_PM',
    'DINNER',
    'SNACK_EXTRA',
    'DRINK',
  ];

  readonly mealTitles: Record<string, string> = {
    BREAKFAST: 'DESAYUNO',
    SNACK_AM: 'MERIENDA AM',
    LUNCH: 'ALMUERZO',
    SNACK_PM: 'MERIENDA PM',
    DINNER: 'CENA',
    SNACK_EXTRA: 'MERIENDA EXTRA',
    DRINK: 'BEBIDAS',
  };

  // Estado del acordeón de ingredientes de cada platillo
  expandedDishIngredients = signal<Record<string, boolean>>({});

  // Modal de Recipe Preview
  selectedDishForPreview = signal<DishItem | null>(null);
  isRecipePreviewOpen = signal<boolean>(false);

  getDayIndex(planId: string): number {
    return this.activeDayIndex()[planId] ?? 0;
  }

  setDayIndex(planId: string, idx: number, event?: Event) {
    if (event) event.stopPropagation();
    this.activeDayIndex.update((state) => ({ ...state, [planId]: idx }));
  }

  prevDay(planId: string, event?: Event) {
    if (event) event.stopPropagation();
    const current = this.getDayIndex(planId);
    const prev = current > 0 ? current - 1 : 6;
    this.setDayIndex(planId, prev);
  }

  // Control de gestos táctiles (Swipe) en mobile para el carrusel
  private touchStartX = 0;
  private touchStartY = 0;

  onTouchStart(event: TouchEvent) {
    if (!event.touches || event.touches.length === 0) return;
    this.touchStartX = event.touches[0].clientX;
    this.touchStartY = event.touches[0].clientY;
  }

  onTouchEnd(planId: string, event: TouchEvent) {
    if (!event.changedTouches || event.changedTouches.length === 0) return;
    const touchEndX = event.changedTouches[0].clientX;
    const touchEndY = event.changedTouches[0].clientY;

    const deltaX = touchEndX - this.touchStartX;
    const deltaY = touchEndY - this.touchStartY;

    // Solo activamos si el gesto fue predominantemente horizontal y supera el umbral de 40px
    if (Math.abs(deltaX) > Math.abs(deltaY) && Math.abs(deltaX) > 40) {
      if (deltaX < 0) {
        // Deslizar hacia la izquierda (swipe left) -> siguiente día
        this.nextDay(planId);
      } else {
        // Deslizar hacia la derecha (swipe right) -> día anterior
        this.prevDay(planId);
      }
    }
  }

  nextDay(planId: string, event?: Event) {
    if (event) event.stopPropagation();
    const current = this.getDayIndex(planId);
    const next = current < 6 ? current + 1 : 0;
    this.setDayIndex(planId, next);
  }

  toggleDishIngredients(dishKey: string, event?: Event) {
    if (event) {
      event.preventDefault();
      event.stopPropagation();
    }
    this.expandedDishIngredients.update((state) => ({
      ...state,
      [dishKey]: !state[dishKey],
    }));
  }

  isDishIngredientsExpanded(dishKey: string): boolean {
    return Boolean(this.expandedDishIngredients()[dishKey]);
  }

  openRecipePreview(dish: DishItem, event?: Event) {
    if (event) {
      event.preventDefault();
      event.stopPropagation();
    }
    this.selectedDishForPreview.set(dish);
    this.isRecipePreviewOpen.set(true);
  }

  closeRecipePreview() {
    this.isRecipePreviewOpen.set(false);
    this.selectedDishForPreview.set(null);
  }

  handleOpenShoppingListForDish(dish: DishItem) {
    this.closeRecipePreview();
    this.onOpenShoppingList.emit(dish);
  }

  openActivePlanShoppingList() {
    const plans = this.weeklyTemplates();
    if (!plans || plans.length === 0) {
      this.onOpenShoppingList.emit();
      return;
    }
    const expandedId = this.expandedPlanIds()[0];
    const activeId = this.activeTemplateId();
    const target =
      (expandedId ? plans.find((p) => p.id === expandedId) : undefined) ||
      plans.find((p) => this.isPlanRunningThisWeek(p)) ||
      (activeId ? plans.find((p) => p.id === activeId) : undefined) ||
      plans.find((p) => p.isActive) ||
      plans[0];
    this.onOpenShoppingList.emit(target ? { weeklyPlanId: target.id } : undefined);
  }

  getDishesForMeal(menu: MenuPlan | null, mealType: string): DishItem[] {
    if (!menu || !menu.dishes) return [];
    return menu.dishes.filter((d) => d.mealType === mealType);
  }

  getLooseIngredientsForMeal(menu: MenuPlan | null, mealType: string): LooseIngredientItem[] {
    if (!menu || !menu.looseIngredients) return [];
    return menu.looseIngredients.filter((li) => li.mealType === mealType);
  }

  getLooseMacros(ing: LooseIngredientItem) {
    const m = calculateLooseIngredientMacros(ing);
    return {
      kcal: Math.round(m.calories),
      protein: Math.round(m.protein),
      carbs: Math.round(m.carbs),
      fats: Math.round(m.fat),
    };
  }

  getLooseIngredientPhoto(ing: LooseIngredientItem): string | null {
    const direct = ing.coverImageUrl || (Array.isArray(ing.photo_urls) ? ing.photo_urls[0] : null);
    if (direct) return direct;
    const catalog = this.intakeService.availableIngredients() || [];
    const idKey = String(ing.ingredientId || '');
    const nameKey = String(ing.name || '').toLowerCase().trim();
    const match = catalog.find(
      (c: any) => (idKey && String(c.id) === idKey) || (nameKey && String(c.name || '').toLowerCase().trim() === nameKey)
    );
    return (match && Array.isArray((match as any).photo_urls) && (match as any).photo_urls[0]) || null;
  }

  getMealItemCount(menu: MenuPlan | null, mealType: string): number {
    return (
      this.getDishesForMeal(menu, mealType).length +
      this.getLooseIngredientsForMeal(menu, mealType).length
    );
  }

  getActiveMealTypes(menu: MenuPlan | null): string[] {
    if (!menu) return [];
    const active = this.mealOrder.filter((mType) => this.getMealItemCount(menu, mType) > 0);
    // Si no tiene nada mapeado por tipo, pero tiene platillos o ingredientes sueltos:
    if (active.length === 0 && ((menu.dishes && menu.dishes.length > 0) || (menu.looseIngredients && menu.looseIngredients.length > 0))) {
      return ['BREAKFAST', 'LUNCH', 'DINNER'];
    }
    return active;
  }


  toggleDayMenu(templateId: string, dayIndex: number, event: Event) {
    event.stopPropagation();
    const key = `${templateId}-${dayIndex}`;
    this.openDropdownKey.update((current) => (current === key ? null : key));
  }

  assignMenuToDay(templateId: string, dayIndex: number, menuId: string | null, event?: Event) {
    if (event) event.stopPropagation();
    let updatedPlanToSave: WeeklyTemplate | null = null;
    this.weeklyTemplates.update((templates) => {
      return templates.map((template) => {
        if (template.id === templateId) {
          const newAssignments = [...template.assignments];
          newAssignments[dayIndex] = { ...newAssignments[dayIndex], menuId };
          const updated = { ...template, assignments: newAssignments };
          updatedPlanToSave = updated;
          return updated;
        }
        return template;
      });
    });
    if (updatedPlanToSave) {
      this.intakeService.saveWeeklyPlan(updatedPlanToSave).subscribe();
    }
    this.openDropdownKey.set(null);
  }

  duplicateTemplate(plan: WeeklyTemplate, event: Event) {
    event.stopPropagation();
    if (!this.canAddMore()) return;

    const athlete = this.athleteId();
    const copyName = `${plan.name} (Copia)`;

    if (athlete) {
      this.intakeService.createWeeklyPlan(athlete, copyName).subscribe({
        next: (created) => {
          if (created) {
            const duplicated: WeeklyTemplate = {
              ...created,
              assignments: [...plan.assignments]
            };
            this.intakeService.saveWeeklyPlan(duplicated).subscribe();
            this.weeklyTemplates.update((templates) =>
              templates.map((t) => (t.id === created.id ? duplicated : t))
            );
          }
        },
        error: () => this.duplicateLocalTemplate(plan, copyName)
      });
    } else {
      this.duplicateLocalTemplate(plan, copyName);
    }
  }

  private duplicateLocalTemplate(plan: WeeklyTemplate, copyName: string) {
    this.weeklyTemplates.update((templates) => {
      const newId = `t-${Date.now()}`;
      const newTemplate: WeeklyTemplate = {
        ...plan,
        id: newId,
        name: copyName,
        isFromCoach: false,
      };
      return [...templates, newTemplate];
    });
  }

  updateTemplateName(templateId: string, newName: string) {
    this.weeklyTemplates.update((templates) =>
      templates.map((t) => (t.id === templateId ? { ...t, name: newName } : t)),
    );
  }

  deleteTemplate(templateId: string, event: Event) {
    event.stopPropagation();
    this.intakeService.deleteWeeklyPlan(templateId).subscribe({
      next: () => {
        this.weeklyTemplates.update((templates) => templates.filter((t) => t.id !== templateId));

      },
      error: (err) => {
        console.warn('Error deleting plan via service, removing locally:', err);
        this.weeklyTemplates.update((templates) => templates.filter((t) => t.id !== templateId));
      }
    });
  }

  saveAll() {
    this.isSaving.set(true);
    const plans = this.weeklyTemplates();
    
    // Guardar todos los planes
    const saveOps = plans.map((p) => this.intakeService.saveWeeklyPlan(p));
    
    if (saveOps.length === 0) {
      this.isSaving.set(false);
      this.isOpen.set(false);
      return;
    }

    let completed = 0;
    saveOps.forEach((op) => {
      op.subscribe({
        next: () => {
          completed++;
          if (completed >= saveOps.length) {
            this.isSaving.set(false);
            this.onSavePlan.emit(plans);
            this.isOpen.set(false);
          }
        },
        error: () => {
          completed++;
          if (completed >= saveOps.length) {
            this.isSaving.set(false);
            this.onSavePlan.emit(plans);
            this.isOpen.set(false);
          }
        }
      });
    });
  }

  getAssignedMenu(assignment: DayAssignment | null | undefined): MenuPlan | null {
    if (!assignment) return null;
    if (assignment.menu) return assignment.menu;
    if (!assignment.menuId) return null;
    return this.availableMenus().find((m) => String(m.id) === String(assignment.menuId)) || null;
  }

  formatQuantity(quantity: number, unit?: string, mode?: string): string {
    return formatQuantity(quantity, unit, mode);
  }

  toFraction(val: number): string {
    return toFraction(val);
  }
  formatDateRange(startDate?: string, endDate?: string): string {
    if (!startDate || !endDate) return 'Sin fechas asignadas';
    try {
      const [sy, sm, sd] = startDate.split('-').map(Number);
      const [ey, em, ed] = endDate.split('-').map(Number);
      const dStart = new Date(sy, sm - 1, sd);
      const dEnd = new Date(ey, em - 1, ed);

      const fStart = new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'short' }).format(dStart);
      const fEnd = new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'short' }).format(dEnd);
      return `${fStart} - ${fEnd}`;
    } catch {
      return `${startDate} - ${endDate}`;
    }
  }

  isPlanRunningThisWeek(plan: WeeklyTemplate): boolean {
    if (!plan.startDate || !plan.endDate) return false;
    const today = new Date();
    const y = today.getFullYear();
    const m = String(today.getMonth() + 1).padStart(2, '0');
    const d = String(today.getDate()).padStart(2, '0');
    const curDateStr = `${y}-${m}-${d}`;
    return curDateStr >= plan.startDate && curDateStr <= plan.endDate;
  }


  updatePlanStartDate(plan: WeeklyTemplate, newDate: string) {
    if (!newDate) return;
    let updatedPlanToSave: WeeklyTemplate | null = null;
    this.weeklyTemplates.update((templates) =>
      templates.map((t) => {
        if (t.id === plan.id) {
          const updated = { ...t, startDate: newDate };
          updatedPlanToSave = updated;
          return updated;
        }
        return t;
      })
    );
    if (updatedPlanToSave) {
      this.intakeService.saveWeeklyPlan(updatedPlanToSave).subscribe();
    }
  }

  updatePlanEndDate(plan: WeeklyTemplate, newDate: string) {
    if (!newDate) return;
    let updatedPlanToSave: WeeklyTemplate | null = null;
    this.weeklyTemplates.update((templates) =>
      templates.map((t) => {
        if (t.id === plan.id) {
          const updated = { ...t, endDate: newDate };
          updatedPlanToSave = updated;
          return updated;
        }
        return t;
      })
    );
    if (updatedPlanToSave) {
      this.intakeService.saveWeeklyPlan(updatedPlanToSave).subscribe();
    }
  }

}