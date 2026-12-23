import { CommonModule } from '@angular/common';
import {
  Component,
  EventEmitter,
  Input,
  OnChanges,
  Output,
  SimpleChanges,
  computed,
  inject,
  signal,
} from '@angular/core';
import { supabaseClient } from '../../../../core/services/supabase.service';
import { AthleteProfile, AthleteService } from '../../../../core/services/athlete.service';
import { IntakeService } from '../../../../core/services/intake.service';
import { RecipeImageCacheService, RecipeImagePipe } from '../../../../core/services/recipe-image-cache.service';
import {
  applyOptimizationToDish,
  calculateLooseIngredientMacros,
  formatQuantity,
  getGramsForQuantity,
  OptimizationTargets,
} from '../../../../core/helpers/nutrition-optimizer';
import { DishIngredient, DishItem, MenuPlan, WeeklyTemplate } from '../../models/intake.models';

const PREDETERMINED_MEALS = new Set(['DESAYUNO', 'MERIENDA_AM', 'ALMUERZO', 'MERIENDA_PM', 'CENA']);

const PLAN_MEAL_ORDER: Array<{ key: string; title: string }> = [
  { key: 'DESAYUNO', title: 'Desayuno' },
  { key: 'MERIENDA_AM', title: 'Merienda AM' },
  { key: 'ALMUERZO', title: 'Almuerzo' },
  { key: 'MERIENDA_PM', title: 'Merienda PM' },
  { key: 'CENA', title: 'Cena' },
  { key: 'EXTRA', title: 'Extra / Snack' },
  { key: 'BEBIDA', title: 'Bebida' },
];

function normalizePlanMealType(raw: any): string {
  const k = String(raw || '').toUpperCase().trim();
  const map: Record<string, string> = {
    BREAKFAST: 'DESAYUNO',
    DESAYUNO: 'DESAYUNO',
    SNACK_AM: 'MERIENDA_AM',
    MERIENDA_AM: 'MERIENDA_AM',
    LUNCH: 'ALMUERZO',
    ALMUERZO: 'ALMUERZO',
    SNACK_PM: 'MERIENDA_PM',
    MERIENDA_PM: 'MERIENDA_PM',
    DINNER: 'CENA',
    CENA: 'CENA',
    SNACK_EXTRA: 'EXTRA',
    SNACK: 'EXTRA',
    EXTRA: 'EXTRA',
    DRINK: 'BEBIDA',
    BEBIDA: 'BEBIDA',
  };
  return map[k] || 'ALMUERZO';
}

export interface HydratedBookDish {
  dishId: string;
  servings: number;
  coverImageUrl?: string | null;
  collageImages?: string[];
  optimized: DishItem;
  isOptimized: boolean;
  badgeLabel?: string;
}

export interface HydratedBookSection {
  meal_type: string;
  title: string;
  targetSummary: { protein: number; carbs: number; fat: number } | null;
  dishes: HydratedBookDish[];
}

export interface HydratedRecipeBook {
  id: string;
  title: string;
  description?: string | null;
  cover_image_url?: string | null;
  isCurrentPlan?: boolean;
  sections: HydratedBookSection[];
}

@Component({
  selector: 'app-athlete-recipe-books-modal',
  standalone: true,
  imports: [CommonModule, RecipeImagePipe],
  template: `
    @if (visible) {
      <div
        class="fixed inset-0 z-[1200] bg-black/65 backdrop-blur-xs flex items-end sm:items-center justify-center sm:p-4"
        (click)="close()"
      >
        <div
          class="bg-white w-full sm:max-w-3xl rounded-t-3xl sm:rounded-3xl overflow-hidden shadow-2xl border border-stone-200 flex flex-col h-[88dvh] sm:h-[85vh]"
          (click)="$event.stopPropagation()"
        >
          <!-- HEADER -->
          <div class="px-5 py-4 border-b border-stone-100  flex items-center justify-between gap-3 shrink-0">
            <div class="flex items-center gap-2.5 min-w-0">
              <div class="w-9 h-9 rounded-2xl bg-kin-primary/15 border border-kin-primary/25 text-kin-primary flex items-center justify-center shrink-0">
                <i class="pi pi-bookmark text-sm"></i>
              </div>
              <div class="min-w-0">
                <h2 class="text-sm sm:text-base font-black uppercase tracking-tight text-stone-900 truncate">
                  Mis Recetarios
                </h2>
                <p class="text-[11px] text-stone-500 truncate">
                  Porciones optimizadas automáticamente a tus macros por comida
                </p>
              </div>
            </div>
            <button
              type="button"
              (click)="close()"
              class="w-8 h-8 rounded-full bg-stone-100 hover:bg-stone-200 text-stone-600 flex items-center justify-center cursor-pointer shrink-0"
            >
              <i class="pi pi-times text-xs"></i>
            </button>
          </div>

          <!-- BODY -->
          <div class="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
            @if (loading()) {
              <div class="py-16 text-center space-y-2">
                <i class="pi pi-spin pi-spinner text-2xl text-kin-primary"></i>
                <p class="text-xs font-bold text-stone-500">Optimizando recetarios para tus macros...</p>
              </div>
            } @else if (books().length === 0) {
              <div class="py-12 text-center space-y-2">
                <i class="pi pi-bookmark text-3xl text-stone-300"></i>
                <p class="text-sm font-black text-stone-800">Sin recetarios asignados</p>
                <p class="text-xs text-stone-500">Cuando tu coach te asigne un recetario, aparecerá aquí.</p>
              </div>
            } @else {
              <!-- Selector de Recetario -->
              @if (books().length > 1) {
                <div class="flex items-center gap-2 overflow-x-auto pb-1">
                  @for (b of books(); track b.id) {
                    <button
                      type="button"
                      (click)="selectBook(b.id)"
                      class="px-3.5 py-2 rounded-2xl border text-xs font-black shrink-0 cursor-pointer transition-all flex items-center gap-2"
                      [ngClass]="selectedBook().id === b.id
                        ? 'bg-stone-900 text-white border-stone-900 shadow-xs'
                        : 'bg-stone-50 text-stone-700 border-stone-200 hover:bg-stone-100'"
                    >
                      <i
                        class="pi text-[10px]"
                        [ngClass]="b.isCurrentPlan ? 'pi-calendar' : 'pi-bookmark'"
                        [class.text-awakin-sun]="selectedBook().id === b.id"
                      ></i>
                      <span>{{ b.title }}</span>
                    </button>
                  }
                </div>
              }

              @if (selectedBook(); as book) {
                <!-- Banner del Recetario -->
                <div class="relative rounded-3xl overflow-hidden bg-stone-900 text-white min-h-[128px] flex items-end p-4">
                  @if (book.cover_image_url) {
                    <img [src]="book.cover_image_url | recipeImg" [alt]="book.title" class="absolute inset-0 w-full h-full object-cover opacity-75" />
                  } @else {
                    @let rows = getBookCoverRows(book);
                    @if (rows.length > 0) {
                      <div class="absolute inset-0 flex flex-col gap-0 opacity-80">
                        @for (row of rows; track $index) {
                          <div class="flex-1 min-h-0 flex flex-row gap-0 w-full">
                            @for (u of row; track $index) {
                              <img [src]="u" class="flex-1 min-w-0 h-full object-cover block" />
                            }
                          </div>
                        }
                      </div>
                    }
                  }
                  <div class="absolute inset-0 bg-gradient-to-t from-black/90 via-black/45 to-black/25"></div>
                  <div class="relative z-10 space-y-0.5">
                    <h3 class="text-base sm:text-lg font-black uppercase tracking-tight">{{ book.title }}</h3>
                    @if (book.description) {
                      <p class="text-[11px] text-stone-200 line-clamp-2">{{ book.description }}</p>
                    }
                  </div>
                </div>

                <!-- Tabs de Secciones / Meal Type -->
                @if (book.sections.length > 0) {
                  <div class="flex flex-wrap gap-1.5">
                    @for (sec of book.sections; track sec.meal_type) {
                      <button
                        type="button"
                        (click)="activeMealType.set(sec.meal_type)"
                        class="px-3 py-1.5 rounded-xl text-[11px] font-black uppercase tracking-wider border cursor-pointer transition-all flex items-center gap-1.5"
                        [ngClass]="activeSection()?.meal_type === sec.meal_type
                          ? 'bg-kin-primary text-white border-kin-primary shadow-xs'
                          : 'bg-white text-stone-700 border-stone-200 hover:bg-stone-50'"
                      >
                        <span>{{ sec.title }}</span>
                        <span class="px-1.5 py-0.2 rounded-full text-[9px] bg-black/10">{{ sec.dishes.length }}</span>
                      </button>
                    }
                  </div>
                } @else {
                  <div class="py-10 text-center space-y-1.5 rounded-2xl border border-dashed border-stone-200 bg-stone-50/70">
                    <i class="pi pi-info-circle text-xl text-stone-400"></i>
                    <p class="text-xs font-bold text-stone-600">No se pudieron cargar las recetas de este recetario.</p>
                  </div>
                }

                @if (activeSection(); as sec) {
                  <!-- Meta de Macros del Atleta para esta Comida -->
                  @if (sec.targetSummary; as ts) {
                    <div class="p-3 rounded-2xl bg-emerald-50/70 border border-emerald-200/80 flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span class="font-black uppercase tracking-wider text-emerald-900 text-[10px] flex items-center gap-1.5">
                        <i class="pi pi-sliders-h text-emerald-600"></i>
                        <span>Tu meta en {{ sec.title }}</span>
                      </span>
                      <div class="flex items-center gap-2.5 text-[11px] font-black">
                        <span class="text-sky-700">{{ ts.protein }}g Prot</span>
                        <span class="text-amber-700">{{ ts.carbs }}g Carb</span>
                        <span class="text-rose-700">{{ ts.fat }}g Gras</span>
                      </div>
                    </div>
                  }

                  <!-- Recetas Optimizadas -->
                  <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    @for (item of sec.dishes; track item.dishId) {
                      @let d = item.optimized;
                      @let exp = isExpanded(sec.meal_type, item.dishId);
                      @let menuKey = sec.meal_type + ':' + item.dishId;
                      <div class="rounded-2xl border border-stone-200 bg-white shadow-xs flex flex-col relative">
                        <div class="relative h-40 w-full bg-stone-900 rounded-t-2xl overflow-hidden">
                          @if (item.collageImages && item.collageImages.length > 1) {
                            <div class="w-full h-full flex flex-row gap-0">
                              @for (imgUrl of item.collageImages.slice(0, 3); track $index) {
                                <img [src]="imgUrl" [alt]="d.name" class="flex-1 min-w-0 h-full object-cover block" />
                              }
                            </div>
                          } @else if (item.coverImageUrl) {
                            <img [src]="item.coverImageUrl | recipeImg: item.dishId" [alt]="d.name" class="w-full h-full object-cover" />
                          } @else {
                            <div class="w-full h-full flex items-center justify-center bg-gradient-to-br from-stone-800 to-stone-950 text-3xl">🍽️</div>
                          }
                          <div class="absolute inset-0 bg-gradient-to-t from-black/90 via-black/35 to-black/25"></div>

                          <div class="absolute top-2.5 left-2.5 right-11 flex items-center justify-between gap-2">
                            <span class="px-2 py-0.5 rounded-lg bg-amber-500 text-white text-[10px] font-black">
                              {{ Math.round(d.totalCalories) }} kcal
                            </span>
                            @if (item.badgeLabel) {
                              <span class="px-2 py-0.5 rounded-full bg-amber-500/95 text-stone-950 text-[9px] font-black uppercase">
                                {{ item.badgeLabel }}
                              </span>
                            } @else if (item.isOptimized) {
                              <span class="px-2 py-0.5 rounded-full bg-emerald-500/90 text-white text-[9px] font-black uppercase">
                                Ajustada a ti
                              </span>
                            }
                          </div>

                          <div class="absolute bottom-2.5 left-3 right-3 text-white space-y-1">
                            <p class="text-xs font-black leading-snug line-clamp-2">{{ d.name }}</p>
                            <div class="flex flex-wrap gap-2 text-[10px] font-bold text-stone-200">
                              <span class="text-sky-300">{{ Math.round(d.totalProtein) }}g P</span>
                              <span class="text-amber-300">{{ Math.round(d.totalCarbs) }}g C</span>
                              <span class="text-rose-300">{{ Math.round(d.totalFats) }}g G</span>
                            </div>
                          </div>
                        </div>

                        <!-- Botón overlay 3 puntos (más acciones: Registrar como comida / Lista de compras) -->
                        <div class="absolute top-2 right-2 z-30">
                          <button
                            type="button"
                            (click)="toggleCardMenu(menuKey, $event)"
                            title="Más acciones"
                            class="w-7 h-7 rounded-full bg-black/55 hover:bg-black/80 border border-white/25 backdrop-blur-md text-white flex items-center justify-center cursor-pointer transition-all active:scale-95 shadow-sm"
                          >
                            <i class="pi pi-ellipsis-v text-[11px]"></i>
                          </button>

                          @if (openCardMenuKey() === menuKey) {
                            <div class="fixed inset-0 z-40" (click)="openCardMenuKey.set(null)"></div>
                            <div
                              class="absolute right-0 top-9 z-50 w-52 bg-white rounded-2xl shadow-2xl border border-stone-200 py-1.5 overflow-hidden"
                              (click)="$event.stopPropagation()"
                            >
                              <button
                                type="button"
                                (click)="onRegisterRecipeAsMeal(d, $event)"
                                class="w-full px-3.5 py-2.5 text-left text-xs font-black text-kin-primary hover:bg-amber-50/80 flex items-center gap-2.5 cursor-pointer transition-colors"
                              >
                                <i class="pi pi-camera text-xs"></i>
                                <span>Registrar como comida</span>
                              </button>
                              <button
                                type="button"
                                (click)="onOpenRecipeShoppingList(d, $event)"
                                class="w-full px-3.5 py-2.5 text-left text-xs font-bold text-stone-700 hover:bg-stone-50 flex items-center gap-2.5 cursor-pointer transition-colors border-t border-stone-100"
                              >
                                <i class="pi pi-shopping-cart text-xs text-emerald-600"></i>
                                <span>Lista de compras</span>
                              </button>
                              <button
                                type="button"
                                (click)="onOpenRecipeMealPrep(d, $event)"
                                class="w-full px-3.5 py-2.5 text-left text-xs font-bold text-amber-800 hover:bg-amber-50 flex items-center gap-2.5 cursor-pointer transition-colors border-t border-stone-100"
                              >
                                <i class="pi pi-calculator text-xs text-amber-600"></i>
                                <span>Calculadora Meal Prep</span>
                              </button>
                            </div>
                          }
                        </div>

                        <div
                          (click)="toggleExpand(sec.meal_type, item.dishId)"
                          class="px-3 py-2 bg-stone-50/80 border-t border-stone-100 flex items-center justify-between cursor-pointer select-none text-[11px] hover:bg-stone-100/70"
                          [class.rounded-b-2xl]="!exp"
                        >
                          <span class="flex items-center gap-1.5 font-bold text-stone-700">
                            <i class="pi pi-chevron-down text-[9px] text-stone-400 transition-transform" [class.rotate-180]="exp"></i>
                            <span>Ver receta ({{ d.ingredients.length || 0 }} ing.{{ d.instructions.length ? ' · ' + d.instructions.length + ' pasos' : '' }})</span>
                          </span>
                          <span class="font-black text-emerald-600">{{ exp ? 'Ocultar' : 'Expandir' }}</span>
                        </div>

                        @if (exp) {
                          <div class="p-3 bg-stone-50/40 border-t border-stone-100 space-y-3 max-h-72 overflow-y-auto">
                            @if (d.prepTimeMinutes || d.utensils.length > 0) {
                              <div class="flex flex-wrap items-center gap-1.5 text-[10px] font-bold text-stone-600">
                                @if (d.prepTimeMinutes) {
                                  <span class="px-2 py-0.5 rounded-md bg-amber-50 border border-amber-200 text-amber-800">
                                    ⏱ {{ d.prepTimeMinutes }} min
                                  </span>
                                }
                                @for (u of d.utensils; track u) {
                                  <span class="px-2 py-0.5 rounded-md bg-white border border-stone-200 text-stone-600">
                                    {{ u }}
                                  </span>
                                }
                              </div>
                            }

                            <div class="space-y-1.5">
                              <span class="text-[10px] font-black uppercase tracking-wider text-stone-500 block">Ingredientes</span>
                              @for (ing of (d.ingredients || []); track ing.id || $index) {
                                <div class="flex items-center justify-between gap-2 text-[11px] py-1 px-2 rounded-lg bg-white border border-stone-200/70">
                                  <span class="font-bold text-stone-800 truncate">{{ ing.name }}</span>
                                  <span class="font-black text-stone-900 shrink-0">{{ fmtIngQty(ing) }}</span>
                                </div>
                              }
                            </div>

                            @if (d.instructions && d.instructions.length > 0) {
                              <div class="space-y-1.5 pt-1 border-t border-stone-200/70">
                                <span class="text-[10px] font-black uppercase tracking-wider text-stone-500 block">Preparación</span>
                                <ol class="space-y-1.5">
                                  @for (step of d.instructions; track $index) {
                                    <li class="flex items-start gap-2 text-[11px] text-stone-700 leading-relaxed bg-white p-2 rounded-lg border border-stone-200/70">
                                      <span class="w-4 h-4 rounded-full bg-kin-primary/15 text-kin-primary font-black text-[9px] flex items-center justify-center shrink-0 mt-0.5">
                                        {{ $index + 1 }}
                                      </span>
                                      <span>{{ step }}</span>
                                    </li>
                                  }
                                </ol>
                              </div>
                            }
                          </div>
                        }
                      </div>
                    }
                  </div>
                }
              }
            }
          </div>
        </div>
      </div>
    }
  `,
})
export class AthleteRecipeBooksModalComponent implements OnChanges {
  private readonly athleteService = inject(AthleteService);
  private readonly intakeService = inject(IntakeService);
  protected readonly Math = Math;

  @Input() visible = false;
  @Input() athlete: AthleteProfile | null = null;
  @Input() weeklyTemplates: WeeklyTemplate[] = [];
  @Input() activeTemplateId: string | null = null;
  @Input() availableMenus: MenuPlan[] = [];
  @Output() visibleChange = new EventEmitter<boolean>();
  @Output() openShoppingList = new EventEmitter<DishItem>();
  @Output() registerAsMeal = new EventEmitter<DishItem>();
  @Output() openMealPrep = new EventEmitter<DishItem>();

  loading = signal(false);
  books = signal<HydratedRecipeBook[]>([]);
  selectedBookId = signal<string | null>(null);
  activeMealType = signal<string>('DESAYUNO');
  expandedMap = signal<Record<string, boolean>>({});
  openCardMenuKey = signal<string | null>(null);

  selectedBook = computed(() => {
    const id = this.selectedBookId();
    return this.books().find((b) => b.id === id) || this.books()[0] || null;
  });

  activeSection = computed(() => {
    const b = this.selectedBook();
    if (!b || !b.sections.length) return null;
    const mt = this.activeMealType();
    return b.sections.find((s) => s.meal_type === mt) || b.sections[0];
  });

  ngOnChanges(changes: SimpleChanges): void {
    if (
      (changes['visible'] && this.visible) ||
      ((changes['athlete'] || changes['weeklyTemplates'] || changes['availableMenus'] || changes['activeTemplateId']) && this.visible)
    ) {
      void this.loadAssignedBooks();
    }
  }

  close(): void {
    this.openCardMenuKey.set(null);
    this.visible = false;
    this.visibleChange.emit(false);
  }

  toggleCardMenu(key: string, event: Event): void {
    event.stopPropagation();
    this.openCardMenuKey.update((curr) => (curr === key ? null : key));
  }

  onOpenRecipeShoppingList(dish: DishItem, event: Event): void {
    event.stopPropagation();
    this.openCardMenuKey.set(null);
    this.openShoppingList.emit(dish);
  }

  onRegisterRecipeAsMeal(dish: DishItem, event: Event): void {
    event.stopPropagation();
    this.openCardMenuKey.set(null);
    this.registerAsMeal.emit(dish);
  }

  onOpenRecipeMealPrep(dish: DishItem, event: Event): void {
    event.stopPropagation();
    this.openCardMenuKey.set(null);
    this.openMealPrep.emit(dish);
  }

  selectBook(id: string): void {
    this.selectedBookId.set(id);
    const b = this.books().find((x) => x.id === id);
    if (b?.sections?.length) {
      this.activeMealType.set(b.sections[0].meal_type);
    }
  }

  isExpanded(mealType: string, dishId: string): boolean {
    return Boolean(this.expandedMap()[`${mealType}:${dishId}`]);
  }

  toggleExpand(mealType: string, dishId: string): void {
    const k = `${mealType}:${dishId}`;
    this.expandedMap.update((curr) => ({ ...curr, [k]: !curr[k] }));
  }

  fmtQty(qty: number, unit?: string, mode?: string): string {
    return formatQuantity(qty, unit, mode);
  }

  fmtIngQty(ing: DishIngredient): string {
    const qty = Number(ing.quantity || 0);
    const mode = ing.mode === 'portions' ? 'portions' : 'g';
    const base = formatQuantity(qty, ing.unit || 'g', mode);
    if (mode === 'portions') {
      const grams = Math.round(
        getGramsForQuantity(
          {
            id: ing.id || '',
            name: ing.name,
            protein: Number(ing.protein || 0),
            carbs: Number(ing.carbs || 0),
            fats: Number(ing.fats || 0),
            calories: Number(ing.calories || 0),
            unit: ing.unit,
            serving_size: Number(ing.serving_size || 100),
            unit_weight_grams: ing.unit_weight_grams ? Number(ing.unit_weight_grams) : undefined,
          },
          qty,
          mode
        )
      );
      return grams > 0 ? `${base} (${grams}g)` : base;
    }
    return base;
  }

  private readonly recipeImageCache = inject(RecipeImageCacheService);

  getBookCoverRows(book: HydratedRecipeBook): string[][] {
    const urls: string[] = [];
    for (const sec of book.sections || []) {
      for (const item of sec.dishes || []) {
        const u = item.coverImageUrl ? this.recipeImageCache.getUrl(item.coverImageUrl, item.dishId) : null;
        if (u && !urls.includes(u)) {
          urls.push(u);
        }
        if (urls.length >= 24) break;
      }
      if (urls.length >= 24) break;
    }
    const n = urls.length;
    if (n === 0) return [];
    if (n === 1) return [urls];
    const rows = Math.max(1, Math.min(n, Math.round(Math.sqrt(n / 1.8))));
    const base = Math.floor(n / rows);
    const extra = n % rows;
    const result: string[][] = [];
    let cursor = 0;
    for (let r = 0; r < rows; r++) {
      const size = r >= rows - extra ? base + 1 : base;
      result.push(urls.slice(cursor, cursor + size));
      cursor += size;
    }
    return result;
  }

  private getAthleteTargetsForMeal(mealType: string): {
    targets: OptimizationTargets | null;
    summary: { protein: number; carbs: number; fat: number } | null;
  } {
    const proto = this.athleteService.currentNutritionProtocol();
    if (!proto) return { targets: null, summary: null };

    const distList = proto.athlete_meal_macro_distributions || [];
    const dist = distList.find((d) => String(d.meal_type || '').toUpperCase() === mealType);
    if (!dist) return { targets: null, summary: null };

    const totalP = Number(proto.protein_target_g || 0);
    const totalC = Number(proto.carbs_target_g || 0);
    const totalF = Number(proto.fats_target_g || 0);

    const p = Math.round(totalP * (Number(dist.protein_pct || 0) / 100));
    const c = Math.round(totalC * (Number(dist.carbs_pct || 0) / 100));
    const f = Math.round(totalF * (Number(dist.fats_pct || 0) / 100));

    if (p <= 0 && c <= 0 && f <= 0) return { targets: null, summary: null };

    return {
      summary: { protein: p, carbs: c, fat: f },
      targets: {
        protein: { min: p, max: p },
        carbs: { min: c, max: c },
        fat: { min: f, max: f },
      },
    };
  }

  private buildCurrentPlanRecipeBook(ingPhotoMap?: Map<string, string>): HydratedRecipeBook | null {
    const templates = this.weeklyTemplates || [];
    if (templates.length === 0) return null;

    const catalog = this.intakeService.availableIngredients() || [];
    const resolveIngPhoto = (li: any): string | null => {
      const raw: any = li?.rawIngredientObj || li || {};
      const direct =
        li?.coverImageUrl ||
        (Array.isArray(li?.photo_urls) && li.photo_urls[0]) ||
        raw.cover_image_url ||
        (Array.isArray(raw.photo_urls) && raw.photo_urls[0]) ||
        raw.image_url ||
        null;
      if (direct) return direct;

      const idKey = String(li?.ingredientId || li?.ingredient_id || li?.id || '');
      const nameKey = String(li?.name || raw.name || '').toLowerCase().trim();
      if (ingPhotoMap) {
        if (idKey && ingPhotoMap.has(idKey)) return ingPhotoMap.get(idKey)!;
        if (nameKey && ingPhotoMap.has(nameKey)) return ingPhotoMap.get(nameKey)!;
      }
      const match = catalog.find(
        (c: any) => (idKey && String(c.id) === idKey) || (nameKey && String(c.name || '').toLowerCase().trim() === nameKey)
      );
      if (match && Array.isArray((match as any).photo_urls) && (match as any).photo_urls[0]) {
        return (match as any).photo_urls[0];
      }
      return null;
    };

    const today = new Date();
    const todayStr = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;

    const activePlan =
      (this.activeTemplateId ? templates.find((t) => String(t.id) === String(this.activeTemplateId)) : undefined) ||
      templates.find((t) => Boolean(t.startDate && t.endDate && todayStr >= t.startDate && todayStr <= t.endDate)) ||
      templates.find((t) => t.isActive) ||
      templates[0];

    if (!activePlan || !Array.isArray(activePlan.assignments) || activePlan.assignments.length === 0) {
      return null;
    }

    const menus = this.availableMenus || [];
    const byMeal = new Map<string, HydratedBookDish[]>();
    const seenKeys = new Set<string>();

    for (const assignment of activePlan.assignments) {
      const menu =
        assignment?.menu ||
        (assignment?.menuId ? menus.find((m) => String(m.id) === String(assignment.menuId)) : null);
      if (!menu) continue;

      // 1. Platos / recetas del plan con sus cantidades exactas ya resueltas
      for (const rawDish of menu.dishes || []) {
        const resolved =
          rawDish.isOptimizerActive && rawDish.optimizerTargets
            ? applyOptimizationToDish(rawDish)
            : rawDish;

        const mealKey = normalizePlanMealType(resolved.mealType);
        const normDishKey = String(resolved.dishId || resolved.name || '')
          .toLowerCase()
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .trim();
        const dedupeKey = `${mealKey}::dish::${normDishKey}`;
        if (seenKeys.has(dedupeKey)) continue;
        seenKeys.add(dedupeKey);

        const dishCopy: DishItem = {
          ...resolved,
          mealType: mealKey,
          isOptimizerActive: false,
        };

        const list = byMeal.get(mealKey) || [];
        list.push({
          dishId: `${resolved.dishId || resolved.id || resolved.name}_${list.length}`,
          servings: Number(resolved.portions || 1),
          coverImageUrl: resolved.coverImageUrl || null,
          optimized: dishCopy,
          isOptimized: false,
          badgeLabel: 'Plan Actual',
        });
        byMeal.set(mealKey, list);
      }

      // 2. Ingredientes sueltos del menú agrupados por mealType como platillo del plan
      const looseByMeal = new Map<string, typeof menu.looseIngredients>();
      for (const li of menu.looseIngredients || []) {
        const mk = normalizePlanMealType(li.mealType);
        const arr = looseByMeal.get(mk) || [];
        arr.push(li);
        looseByMeal.set(mk, arr);
      }

      for (const [mealKey, looseItems] of looseByMeal.entries()) {
        if (!looseItems || looseItems.length === 0) continue;
        const ingSig = looseItems
          .map((li) => String(li.name || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim())
          .sort()
          .join('|');
        const dedupeKey = `${mealKey}::loose::${ingSig}`;
        if (seenKeys.has(dedupeKey)) continue;
        seenKeys.add(dedupeKey);

        let kcal = 0;
        let prot = 0;
        let carbs = 0;
        let fats = 0;
        const loosePhotos: string[] = [];
        const dishIngs: DishIngredient[] = looseItems.map((li, idx) => {
          const m = calculateLooseIngredientMacros(li);
          kcal += Number(m.calories || 0);
          prot += Number(m.protein || 0);
          carbs += Number(m.carbs || 0);
          fats += Number(m.fat || 0);
          const raw: any = (li as any).rawIngredientObj || li;
          const photoUrl = resolveIngPhoto(li);
          if (photoUrl && !loosePhotos.includes(photoUrl)) {
            loosePhotos.push(photoUrl);
          }
          return {
            id: li.id || `loose_${idx}`,
            ingredient_id: li.ingredientId || li.id,
            name: li.name || raw.name || 'Ingrediente',
            quantity: Number(li.quantity || 0),
            unit: li.unit || raw.unit || 'g',
            calories: Number(raw.calories || 0),
            protein: Number(raw.protein || 0),
            carbs: Number(raw.carbs || 0),
            fats: Number(raw.fats || 0),
            serving_size: Number(raw.serving_size || 100),
            unit_weight_grams: raw.unit_weight_grams ? Number(raw.unit_weight_grams) : undefined,
            mode: li.mode === 'portions' ? 'portions' : 'g',
          };
        });

        const title = looseItems.map((li) => li.name).filter(Boolean).join(' + ') || 'Ingredientes del Plan';
        const list = byMeal.get(mealKey) || [];
        const syntheticId = `plan_loose_${mealKey}_${list.length}`;
        const syntheticDish: DishItem = {
          id: syntheticId,
          dishId: syntheticId,
          name: title,
          mealType: mealKey,
          prepTimeMinutes: 0,
          coverImageUrl: loosePhotos[0] || null,
          portions: 1,
          totalCalories: Math.round(kcal),
          totalProtein: Math.round(prot * 10) / 10,
          totalCarbs: Math.round(carbs * 10) / 10,
          totalFats: Math.round(fats * 10) / 10,
          tags: [],
          instructions: [],
          utensils: [],
          ingredients: dishIngs,
          isOptimizerActive: false,
        };

        list.push({
          dishId: syntheticId,
          servings: 1,
          coverImageUrl: loosePhotos[0] || null,
          collageImages: loosePhotos.length > 1 ? loosePhotos : undefined,
          optimized: syntheticDish,
          isOptimized: false,
          badgeLabel: 'Plan Actual',
        });
        byMeal.set(mealKey, list);
      }
    }

    const sections: HydratedBookSection[] = [];
    for (const def of PLAN_MEAL_ORDER) {
      const dishes = byMeal.get(def.key);
      if (dishes && dishes.length > 0) {
        const targetRes = PREDETERMINED_MEALS.has(def.key) ? this.getAthleteTargetsForMeal(def.key) : { summary: null };
        sections.push({
          meal_type: def.key,
          title: def.title,
          targetSummary: targetRes.summary,
          dishes,
        });
      }
    }

    if (sections.length === 0) return null;

    return {
      id: '__CURRENT_PLAN__',
      title: 'Plan Actual',
      description: activePlan.name
        ? `Cantidades y recetas exactas de tu plan semanal: ${activePlan.name}`
        : 'Cantidades y recetas exactas de tu plan semanal activo',
      cover_image_url: null,
      isCurrentPlan: true,
      sections,
    };
  }

  private async loadMissingLooseIngredientPhotos(): Promise<Map<string, string>> {
    const map = new Map<string, string>();
    const catalog = this.intakeService.availableIngredients() || [];
    for (const c of catalog) {
      const u = Array.isArray((c as any).photo_urls) ? (c as any).photo_urls[0] : null;
      if (u) {
        if (c.id) map.set(String(c.id), u);
        if (c.name) map.set(String(c.name).toLowerCase().trim(), u);
      }
    }

    const missingIds = new Set<string>();
    const menus = this.availableMenus || [];
    for (const t of this.weeklyTemplates || []) {
      for (const a of t.assignments || []) {
        const menu = a?.menu || (a?.menuId ? menus.find((m) => String(m.id) === String(a.menuId)) : null);
        for (const li of menu?.looseIngredients || []) {
          const id = String(li.ingredientId || '');
          const nameKey = String(li.name || '').toLowerCase().trim();
          const hasPhoto = Boolean(li.coverImageUrl || li.photo_urls?.[0] || (id && map.has(id)) || (nameKey && map.has(nameKey)));
          if (!hasPhoto && id && /^[0-9a-f-]{30,}$/i.test(id)) {
            missingIds.add(id);
          }
        }
      }
    }

    if (missingIds.size > 0) {
      try {
        const { data } = await supabaseClient
          .from('intake_ingredients')
          .select('id, name, photo_urls')
          .in('id', Array.from(missingIds));
        for (const row of data || []) {
          const u = Array.isArray(row?.photo_urls) ? row.photo_urls[0] : null;
          if (u) {
            if (row.id) map.set(String(row.id), u);
            if (row.name) map.set(String(row.name).toLowerCase().trim(), u);
          }
        }
      } catch {
        // Fallback silencioso
      }
    }
    return map;
  }

  private async loadAssignedBooks(): Promise<void> {
    const athleteId = this.athlete?.id;
    const ingPhotoMap = await this.loadMissingLooseIngredientPhotos();
    const currentPlanBook = this.buildCurrentPlanRecipeBook(ingPhotoMap);
    if (!athleteId) {
      this.books.set(currentPlanBook ? [currentPlanBook] : []);
      return;
    }

    this.loading.set(true);
    try {
      const { data: links } = await supabaseClient
        .from('athlete_recipe_books')
        .select('recipe_book_id')
        .eq('athlete_id', athleteId)
        .eq('is_active', true);

      const bookIds = Array.from(
        new Set((links || []).map((l: any) => l?.recipe_book_id).filter(Boolean))
      );

      let rawBooks: any[] = [];
      if (bookIds.length > 0) {
        const { data: rawBooksData } = await supabaseClient
          .from('recipe_books')
          .select('*')
          .in('id', bookIds);
        rawBooks = rawBooksData || [];
      }

      if (rawBooks.length === 0) {
        const onlyPlan = currentPlanBook ? [currentPlanBook] : [];
        this.books.set(onlyPlan);
        if (onlyPlan.length > 0) {
          this.selectedBookId.set(onlyPlan[0].id);
          if (onlyPlan[0].sections.length > 0) {
            this.activeMealType.set(onlyPlan[0].sections[0].meal_type);
          }
        }
        return;
      }

      const dishIds = new Set<string>();
      for (const b of rawBooks) {
        for (const sec of b.sections || []) {
          for (const ref of sec.recipes || []) {
            if (ref?.dish_id) dishIds.add(ref.dish_id);
          }
        }
      }

      const dishMap = new Map<string, any>();
      if (dishIds.size > 0) {
        const idsArr = Array.from(dishIds);
        const { data: dishes, error: dishesErr } = await supabaseClient
          .from('intake_dishes')
          .select('*, intake_dish_ingredients!intake_dish_ingredients_dish_id_fkey(*, intake_ingredients(*))')
          .in('id', idsArr);

        if (!dishesErr && dishes) {
          for (const d of dishes) {
            dishMap.set(d.id, d);
          }
        } else {
          console.warn('Fallback cargando intake_dishes sin join:', dishesErr);
          const [{ data: plainDishes }, { data: dishIngs }] = await Promise.all([
            supabaseClient.from('intake_dishes').select('*').in('id', idsArr),
            supabaseClient.from('intake_dish_ingredients').select('*, intake_ingredients(*)').in('dish_id', idsArr),
          ]);
          const ingByDish = new Map<string, any[]>();
          for (const di of dishIngs || []) {
            const list = ingByDish.get(di.dish_id) || [];
            list.push(di);
            ingByDish.set(di.dish_id, list);
          }
          for (const d of plainDishes || []) {
            dishMap.set(d.id, { ...d, intake_dish_ingredients: ingByDish.get(d.id) || [] });
          }
        }
      }

      const hydrated: HydratedRecipeBook[] = rawBooks.map((b: any) => {
        const sections: HydratedBookSection[] = [];
        for (const sec of b.sections || []) {
          const mealType = String(sec.meal_type || 'DESAYUNO').toUpperCase();
          const isPredetermined = PREDETERMINED_MEALS.has(mealType);

          // Para los meal_types predeterminados se obvian los optimizer_targets del recetario
          // y se usa la distribución de macros del cliente.
          let targetsToUse: OptimizationTargets | null = null;
          let targetSummary: { protein: number; carbs: number; fat: number } | null = null;

          if (isPredetermined) {
            const res = this.getAthleteTargetsForMeal(mealType);
            targetsToUse = res.targets;
            targetSummary = res.summary;
          } else if (sec.is_optimizer_active && sec.optimizer_targets) {
            const ot = sec.optimizer_targets;
            targetsToUse = {
              protein: ot.protein || { min: 0, max: 100 },
              carbs: ot.carbs || { min: 0, max: 100 },
              fat: ot.fats || ot.fat || { min: 0, max: 100 },
            };
          }

          const dishes: HydratedBookDish[] = [];
          for (const ref of sec.recipes || []) {
            const rawDish = dishMap.get(ref.dish_id);
            if (!rawDish) continue;

            const servings = Math.max(0.25, Number(ref.servings || 1));
            const baseIngs: DishIngredient[] = (rawDish.intake_dish_ingredients || []).map((di: any, idx: number) => {
              const ing = di.intake_ingredients || {};
              return {
                id: di.id || ing.id || `ing_${idx}`,
                ingredient_id: di.ingredient_id || ing.id,
                name: ing.name || 'Ingrediente',
                quantity: Number(di.quantity || 0) * servings,
                unit: ing.unit || 'g',
                calories: Number(ing.calories || 0),
                protein: Number(ing.protein || 0),
                carbs: Number(ing.carbs || 0),
                fats: Number(ing.fats || 0),
                serving_size: Number(ing.serving_size || 100),
                unit_weight_grams: ing.unit_weight_grams ? Number(ing.unit_weight_grams) : undefined,
                mode: di.mode === 'portions' ? 'portions' : 'g',
              };
            });

            const dishItem: DishItem = {
              id: rawDish.id,
              dishId: rawDish.id,
              name: rawDish.name,
              mealType,
              prepTimeMinutes: Number(rawDish.prep_time_minutes || 0),
              coverImageUrl: rawDish.cover_image_url || null,
              portions: servings,
              totalCalories: Number(rawDish.total_calories || 0) * servings,
              totalProtein: Number(rawDish.total_protein || 0) * servings,
              totalCarbs: Number(rawDish.total_carbs || 0) * servings,
              totalFats: Number(rawDish.total_fats || 0) * servings,
              tags: Array.isArray(rawDish.tags) ? rawDish.tags : [],
              instructions: Array.isArray(rawDish.instructions) ? rawDish.instructions : [],
              utensils: Array.isArray(rawDish.utensils) ? rawDish.utensils : [],
              ingredients: baseIngs,
              isOptimizerActive: Boolean(targetsToUse),
              optimizerTargets: targetsToUse || undefined,
            };

            const optimized = targetsToUse ? applyOptimizationToDish(dishItem) : dishItem;
            dishes.push({
              dishId: rawDish.id,
              servings,
              coverImageUrl: rawDish.cover_image_url || null,
              optimized,
              isOptimized: Boolean(targetsToUse),
            });
          }

          if (dishes.length > 0) {
            sections.push({
              meal_type: mealType,
              title: sec.title || mealType,
              targetSummary,
              dishes,
            });
          }
        }

        return {
          id: b.id,
          title: b.title,
          description: b.description,
          cover_image_url: b.cover_image_url,
          sections,
        };
      });

      const finalBooks = currentPlanBook ? [currentPlanBook, ...hydrated] : hydrated;
      this.books.set(finalBooks);
      if (finalBooks.length > 0) {
        const currentSelected = this.selectedBookId();
        const stillExists = currentSelected && finalBooks.some((b) => b.id === currentSelected);
        const targetBook = stillExists
          ? finalBooks.find((b) => b.id === currentSelected)!
          : finalBooks[0];
        this.selectedBookId.set(targetBook.id);
        if (targetBook.sections.length > 0) {
          this.activeMealType.set(targetBook.sections[0].meal_type);
        }
      }
    } catch (err) {
      console.warn('Error cargando recetarios asignados:', err);
    } finally {
      this.loading.set(false);
    }
  }
}
