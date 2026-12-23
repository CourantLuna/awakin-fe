import { CommonModule } from '@angular/common';
import { Component, computed, effect, inject, input, model, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AthleteService } from '../../../../core/services/athlete.service';
import { ThemeService } from '../../../../core/services/theme.service';
import { ShoppingListPdfBranding } from '../../../../core/helpers/shopping-list.helper';
import {
  generateMealPrepPdf,
  MealPrepPdfPhotoItem,
} from '../../../../core/helpers/meal-prep-pdf.helper';

export interface MealPrepDayOption {
  day: number;
  label: string;
  short: string;
  kcal?: number;
  protein?: number;
  carbs?: number;
  fat?: number;
}

export interface MealPrepBaseIngredient {
  name: string;
  gramsPerDay: number;
  quantityPerDay: number;
  unit: string;
  mode: 'g' | 'portions';
  unitWeightGrams?: number;
  sourceRecipe?: string;
  sourceMealType?: string;
  sourceDay?: number;
}

export interface MealPrepSource {
  title: string;
  subtitle?: string;
  kcalPerDay?: number;
  proteinPerDay?: number;
  carbsPerDay?: number;
  fatPerDay?: number;
  defaultDays?: number;
  isWeeklyBatch?: boolean;
  ingredients: MealPrepBaseIngredient[];
  instructions?: string[];
  photoItems?: MealPrepPdfPhotoItem[];
  availableDays?: MealPrepDayOption[];
}

type PrepGroup = 'batch_cook' | 'discrete' | 'fresh_serve';

interface PrepAllocation {
  recipeName: string;
  mealType?: string;
  totalTuppers: number;
  gramsPerTupper: number;
  qtyPerTupper: number;
  totalGrams: number;
  totalQty: number;
  shareRatio: number;
}

interface ComputedPrepItem {
  key: string;
  name: string;
  group: PrepGroup;
  planState: 'raw' | 'cooked' | 'neutral';
  yieldFactor: number | null;
  totalPlanGrams: number;
  gramsPerDay: number;
  gramsPerTupper: number;
  totalTuppers: number;
  totalQty: number;
  qtyPerDay: number;
  qtyPerTupper: number;
  unit: string;
  mode: 'g' | 'portions';
  estimatedRawTotalG: number | null;
  estimatedCookedTotalG: number | null;
  estimatedCookedPerTupperG: number | null;
  tip: string;
  allocations: PrepAllocation[];
}

const YIELD_RULES: Array<{ re: RegExp; factor: number; label: string }> = [
  { re: /\b(pastas?|espaguetis?|spaghetti|macarrones?|penne|fusilli|fideos?|tallarines?)\b/i, factor: 2.3, label: 'absorbe agua (~2.3× al cocer)' },
  { re: /\b(arroz|quinoa|quinua|cuscus|couscous|cebada|bulgur)\b/i, factor: 2.6, label: 'absorbe agua (~2.6× al cocer)' },
  { re: /\b(avena)\b/i, factor: 3.0, label: 'absorbe líquido (~3× cocida)' },
  { re: /\b(lentejas?|garbanzos?|habichuelas?|frijoles?|porotos?|alubias?|guandules?)\b/i, factor: 2.5, label: 'absorbe agua (~2.5× al cocer)' },
  { re: /\b(pollo|pechugas?|muslos?|pavo|carne|res|ternera|cerdo|lomo|molida|bistec|churrasco|filetes?)\b/i, factor: 0.75, label: 'reduce ~25% de agua al cocinar' },
  { re: /\b(salmon|atun|pescado|tilapia|merluza|bacalao|camarones?|mariscos?)\b/i, factor: 0.8, label: 'reduce ~20% de agua al cocinar' },
  { re: /\b(papas?|patatas?|batatas?|camotes?|yuca|platanos?|name|yautia)\b/i, factor: 0.9, label: 'pierde ~10% de humedad al cocer/hornear' },
];

const FRESH_SERVE_RE =
  /\b(aguacate|palta|lechuga|espinaca|rucula|pepino|tomate|cebolla|limon|cilantro|perejil|ensalada|fresa|arandano|frambuesa|mora|manzana|pera|banano|guineo|mango|pina|kiwi|fruta|yogur|yogurt|kefir|queso\s+cottage|ricotta|queso\s+fresco|queso\s+parmesano|parmesano|pan|bagel|tostada|galleta|granola|chia|linaza|almendra|nuez|mani|mantequilla|ghee|aceite|vinagre|sal|pimienta|especia|condimento|canela|vainilla|stevia|edulcorante|miel|salsa|aderezo|mayonesa|mostaza|cafe|leche|bebida|bolsita|infusion|te\s+verde|te\s+negro|cacao)\b/i;

function normalizeAscii(val: string): string {
  return String(val || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

@Component({
  selector: 'app-meal-prep-calculator-modal',
  standalone: true,
  imports: [CommonModule, FormsModule],
  template: `
    @if (visible() && source(); as src) {
      <div class="fixed inset-0 z-[99980] bg-black/75 backdrop-blur-xs flex items-end sm:items-center justify-center sm:p-4"
        (click)="close()">
        <div class="bg-white w-full sm:max-w-2xl max-h-[92dvh] rounded-t-3xl sm:rounded-3xl shadow-2xl border border-stone-200 flex flex-col overflow-hidden"
          (click)="$event.stopPropagation()">

          <!-- HEADER -->
          <div class="px-5 py-4 border-b border-stone-100 bg-stone-50/80 flex items-start justify-between gap-3 shrink-0">
            <div class="flex items-start gap-3 min-w-0">
              <div class="w-10 h-10 rounded-2xl bg-amber-500/15 border border-amber-500/30 text-amber-600 flex items-center justify-center shrink-0">
                <i class="pi pi-calculator text-base"></i>
              </div>
              <div class="min-w-0">
                <p class="text-[10px] font-black uppercase tracking-widest text-awakin-sun">Calculadora Meal Prep</p>
                <h2 class="text-sm sm:text-base font-black text-stone-900 truncate">{{ src.title }}</h2>
                @if (src.subtitle) {
                  <p class="text-[11px] font-semibold text-stone-500 truncate">{{ src.subtitle }}</p>
                }
              </div>
            </div>
            <button type="button" (click)="close()"
              class="w-9 h-9 rounded-full bg-white hover:bg-stone-100 border border-stone-200 text-stone-500 flex items-center justify-center cursor-pointer shrink-0">
              <i class="pi pi-times text-xs"></i>
            </button>
          </div>

          <!-- SELECTOR DE DÍAS / TUPPERS -->
          <div class="px-5 py-3.5 border-b border-stone-100 bg-white space-y-2.5 shrink-0">
            <div class="flex items-center justify-between gap-2 flex-wrap">
              <span class="text-[11px] font-black uppercase tracking-wider text-stone-600">
                @if (src.isWeeklyBatch) {
                  Plan semanal completo (7 días ya sumados · divide tus tuppers)
                } @else {
                  ¿Para cuántos días / tuppers vas a cocinar?
                }
              </span>
              <div class="flex items-center gap-1.5">
                <button type="button" (click)="changeDays(-1)" [disabled]="days() <= 1"
                  class="w-7 h-7 rounded-lg bg-stone-100 hover:bg-stone-200 text-stone-700 font-black text-xs flex items-center justify-center cursor-pointer disabled:opacity-40">
                  -
                </button>
                <span class="min-w-[74px] text-center text-xs font-black text-stone-900">
                  @if (src.isWeeklyBatch) {
                    {{ days() }} {{ days() === 1 ? 'semana' : 'semanas' }}
                  } @else {
                    {{ days() }} {{ days() === 1 ? 'día' : 'días' }}
                  }
                </span>
                <button type="button" (click)="changeDays(1)" [disabled]="days() >= 14"
                  class="w-7 h-7 rounded-lg bg-stone-100 hover:bg-stone-200 text-stone-700 font-black text-xs flex items-center justify-center cursor-pointer disabled:opacity-40">
                  +
                </button>
              </div>
            </div>

            @if (src.isWeeklyBatch && src.availableDays && src.availableDays.length > 1) {
              <div class="space-y-1.5">
                <div class="flex items-center justify-between gap-2 flex-wrap">
                  <span class="text-[10px] font-black uppercase tracking-wider text-stone-500">
                    Días incluidos ({{ selectedWeekDays().length }} / {{ src.availableDays.length }}):
                  </span>
                  <div class="flex items-center gap-1">
                    <button type="button" (click)="selectAllWeekDays()"
                      class="px-2 py-0.5 rounded-lg bg-stone-100 hover:bg-stone-200 text-[10px] font-black text-stone-700 cursor-pointer">
                      Todos
                    </button>
                    <button type="button" (click)="selectWeekDayPreset([1, 2, 3, 4])"
                      class="px-2 py-0.5 rounded-lg bg-stone-100 hover:bg-stone-200 text-[10px] font-black text-stone-700 cursor-pointer">
                      Lun–Jue
                    </button>
                    <button type="button" (click)="selectWeekDayPreset([1, 2, 3, 4, 5])"
                      class="px-2 py-0.5 rounded-lg bg-stone-100 hover:bg-stone-200 text-[10px] font-black text-stone-700 cursor-pointer">
                      Lun–Vie
                    </button>
                    <button type="button" (click)="selectWeekDayPreset([5, 6, 7])"
                      class="px-2 py-0.5 rounded-lg bg-stone-100 hover:bg-stone-200 text-[10px] font-black text-stone-700 cursor-pointer">
                      Vie–Dom
                    </button>
                  </div>
                </div>
                <div class="flex items-center gap-1.5 flex-wrap">
                  @for (wd of src.availableDays; track wd.day) {
                    <button type="button" (click)="toggleWeekDay(wd.day)"
                      class="px-2.5 py-1.5 rounded-xl text-xs font-black transition-all cursor-pointer border"
                      [ngClass]="isWeekDaySelected(wd.day)
                        ? 'bg-stone-900 text-white border-stone-900 shadow-2xs'
                        : 'bg-stone-50 text-stone-400 border-stone-200 hover:bg-stone-100'">
                      {{ wd.short }}
                    </button>
                  }
                </div>
              </div>
            } @else if (!src.isWeeklyBatch) {
            <div class="flex items-center gap-1.5 overflow-x-auto pb-0.5">
              @for (d of quickDays; track d) {
                <button type="button" (click)="setDays(d)"
                  class="px-3 py-1.5 rounded-xl text-xs font-black transition-all cursor-pointer shrink-0 border"
                  [ngClass]="days() === d
                    ? 'bg-stone-900 text-white border-stone-900 shadow-2xs'
                    : 'bg-stone-50 text-stone-600 border-stone-200 hover:bg-stone-100'">
                  {{ d }} días
                </button>
              }
            </div>
            }

            @if (effectiveMacros(); as em) {
              <div class="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-amber-50/70 border border-amber-200/70 text-[11px]">
                <span class="font-bold text-amber-900">{{ src.isWeeklyBatch ? 'Promedio diario:' : '1 tupper (1 día):' }}</span>
                <span class="font-black text-stone-900">
                  {{ em.kcal | number:'1.0-0' }} kcal
                  @if (em.protein != null) {
                    <span class="text-stone-500 font-bold">
                      · {{ em.protein | number:'1.0-0' }}P / {{ em.carbs | number:'1.0-0' }}C / {{ em.fat | number:'1.0-0' }}G
                    </span>
                  }
                </span>
              </div>
            }
          </div>

          <!-- CONTENIDO SCROLLEABLE -->
          <div class="flex-1 overflow-y-auto p-5 space-y-5">
            <!-- Progreso checklist -->
            @if (items().length > 0) {
              <div class="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-2xl bg-stone-50 border border-stone-200/80">
                <div class="flex items-center gap-2 text-xs font-black text-stone-700">
                  <i class="pi pi-check-square text-emerald-600"></i>
                  <span>Checklist de cocina: {{ checkedCount() }} / {{ items().length }}</span>
                </div>
                @if (checkedCount() > 0) {
                  <button type="button" (click)="resetChecklist()"
                    class="text-[10px] font-bold text-stone-500 hover:text-stone-800 cursor-pointer">
                    Reiniciar
                  </button>
                }
              </div>
            }

            <!-- BLOQUE 1: COCINAR EN LOTE (BATCH COOKING + DIVISOR BALANZA) -->
            @if (batchCookItems().length > 0) {
              <section class="space-y-2.5">
                <div class="flex items-center justify-between gap-2">
                  <h3 class="text-xs font-black uppercase tracking-wider text-stone-900 flex items-center gap-1.5">
                    <span>🔥</span>
                    <span>Cocinar en lote ({{ src.isWeeklyBatch ? (days() + (days() === 1 ? ' semana' : ' semanas')) : ('para ' + days() + ' tuppers') }})</span>
                  </h3>
                  <span class="text-[10px] font-bold text-stone-400">Con divisor de balanza</span>
                </div>

                @for (item of batchCookItems(); track item.key) {
                  @let showAllocs = item.allocations.length > 1 || (src.isWeeklyBatch && item.allocations.length > 0);
                  <div class="rounded-2xl border p-3.5 space-y-2.5 transition-all"
                    [ngClass]="isChecked(item.key) ? 'bg-emerald-50/40 border-emerald-200' : 'bg-white border-stone-200/90'">
                    <div class="flex items-start gap-2.5">
                      <button type="button" (click)="toggleChecked(item.key)"
                        class="w-5 h-5 mt-0.5 rounded-md border flex items-center justify-center shrink-0 cursor-pointer transition-colors"
                        [ngClass]="isChecked(item.key) ? 'bg-emerald-600 border-emerald-600 text-white' : 'bg-white border-stone-300 text-transparent'">
                        <i class="pi pi-check text-[10px]"></i>
                      </button>
                      <div class="flex-1 min-w-0">
                        <p class="text-xs font-black text-stone-900" [class.line-through]="isChecked(item.key)" [class.opacity-60]="isChecked(item.key)">
                          {{ item.name }}
                        </p>
                        <p class="text-[11px] font-bold text-amber-800 mt-0.5">
                          @if (item.planState === 'raw') {
                            Pesa en CRUDO: <strong>{{ item.totalPlanGrams | number:'1.0-0' }} g</strong>
                            @if (item.estimatedCookedTotalG) {
                              <span class="text-stone-500 font-semibold"> (≈ {{ item.estimatedCookedTotalG | number:'1.0-0' }} g cocido{{ !showAllocs ? ' · ' + (item.estimatedCookedPerTupperG | number:'1.0-0') + ' g/tupper' : '' }})</span>
                            }
                          } @else if (item.planState === 'cooked') {
                            Total cocido del plan: <strong>{{ item.totalPlanGrams | number:'1.0-0' }} g</strong>
                            @if (!showAllocs) {
                              <span> ({{ item.gramsPerTupper | number:'1.0-0' }} g/tupper × {{ item.totalTuppers }})</span>
                            } @else {
                              <span> ({{ item.totalTuppers }} tuppers)</span>
                            }
                            @if (item.estimatedRawTotalG) {
                              <span class="text-stone-500 font-semibold"> · Compra/pesa ≈ {{ item.estimatedRawTotalG | number:'1.0-0' }} g en crudo</span>
                            }
                          } @else {
                            Total a cocinar: <strong>{{ item.totalPlanGrams | number:'1.0-0' }} g</strong>
                            @if (!showAllocs) {
                              <span> ({{ item.gramsPerTupper | number:'1.0-0' }} g/tupper × {{ item.totalTuppers }})</span>
                            } @else {
                              <span> ({{ item.totalTuppers }} tuppers)</span>
                            }
                          }
                        </p>

                        <!-- Desglose por receta / comida -->
                        @if (showAllocs) {
                          <div class="mt-2 space-y-1 rounded-xl bg-stone-50 border border-stone-200/70 p-2">
                            <p class="text-[9px] font-black uppercase tracking-wider text-stone-400">Distribución por receta / comida:</p>
                            @for (al of item.allocations; track al.recipeName + ':' + (al.mealType || '')) {
                              <div class="flex flex-wrap items-center justify-between gap-1.5 text-[11px]">
                                <span class="text-stone-700 font-semibold min-w-0 truncate">
                                  <strong class="text-stone-900">{{ al.recipeName }}</strong>
                                  @if (al.mealType) {
                                    <span class="text-stone-400"> ({{ al.mealType }})</span>
                                  }
                                </span>
                                <div class="flex items-center gap-1.5 shrink-0">
                                  <span class="px-1.5 py-0.5 rounded-md bg-white border border-stone-200 text-[10px] font-black text-stone-700">
                                    {{ al.totalTuppers }}× {{ al.gramsPerTupper | number:'1.0-0' }} g
                                  </span>
                                  @if (getActualForAllocation(item.key, al); as realAlG) {
                                    <span class="px-1.5 py-0.5 rounded-md bg-emerald-600 text-white text-[10px] font-black">
                                      Real: {{ realAlG | number:'1.0-0' }} g/tupper
                                    </span>
                                  }
                                </div>
                              </div>
                            }
                          </div>
                        }

                        @if (item.tip) {
                          <p class="text-[10px] text-stone-400 font-medium mt-1">{{ item.tip }}</p>
                        }
                      </div>
                    </div>

                    <!-- Divisor de balanza real (Peso cocido real ÷ tuppers) -->
                    <div class="pl-7 flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-stone-100">
                      <label class="flex items-center gap-1.5 text-[10px] font-bold text-stone-600">
                        <span>Peso real ya cocido (g):</span>
                        <input type="number" min="0" step="any"
                          [ngModel]="actualCookedWeights()[item.key] ?? ''"
                          (ngModelChange)="setActualCookedWeight(item.key, $event)"
                          placeholder="Ej: {{ item.estimatedCookedTotalG || item.totalPlanGrams }}"
                          class="w-20 h-7 rounded-lg border border-stone-200 bg-stone-50 px-2 text-xs font-black text-stone-900 text-center outline-hidden focus:border-amber-500" />
                      </label>
                      @if (!showAllocs && getActualPerTupper(item); as exactG) {
                        <span class="px-2.5 py-1 rounded-xl bg-emerald-600 text-white text-[11px] font-black shadow-2xs">
                          Sirve {{ exactG | number:'1.0-0' }} g por tupper (× {{ item.totalTuppers }})
                        </span>
                      }
                    </div>
                  </div>
                }
              </section>
            }

            <!-- BLOQUE 2: PORCIONES / UNIDADES -->
            @if (discreteItems().length > 0) {
              <section class="space-y-2">
                <h3 class="text-xs font-black uppercase tracking-wider text-stone-900 flex items-center gap-1.5">
                  <span>🥚</span>
                  <span>Unidades y Porciones</span>
                </h3>
                @for (item of discreteItems(); track item.key) {
                  @let showAllocs = item.allocations.length > 1 || (src.isWeeklyBatch && item.allocations.length > 0);
                  <div class="rounded-2xl border p-3 space-y-2 transition-all"
                    [ngClass]="isChecked(item.key) ? 'bg-emerald-50/40 border-emerald-200' : 'bg-white border-stone-200/90'">
                    <div class="flex items-center justify-between gap-3">
                      <div class="flex items-center gap-2.5 min-w-0">
                        <button type="button" (click)="toggleChecked(item.key)"
                          class="w-5 h-5 rounded-md border flex items-center justify-center shrink-0 cursor-pointer"
                          [ngClass]="isChecked(item.key) ? 'bg-emerald-600 border-emerald-600 text-white' : 'bg-white border-stone-300 text-transparent'">
                          <i class="pi pi-check text-[10px]"></i>
                        </button>
                        <div class="min-w-0">
                          <p class="text-xs font-black text-stone-900 truncate" [class.line-through]="isChecked(item.key)" [class.opacity-60]="isChecked(item.key)">
                            {{ item.name }}
                          </p>
                          <p class="text-[10px] font-semibold text-stone-500">
                            @if (showAllocs) {
                              En {{ item.totalTuppers }} {{ item.totalTuppers === 1 ? 'comida' : 'comidas' }}
                            } @else {
                              {{ formatQtyNum(item.qtyPerTupper) }} {{ item.unit }} por tupper ({{ item.gramsPerTupper | number:'1.0-0' }} g)
                            }
                          </p>
                        </div>
                      </div>
                      <span class="px-2.5 py-1 rounded-xl bg-stone-100 text-stone-900 text-xs font-black shrink-0">
                        {{ formatQtyNum(item.totalQty) }} {{ item.unit }}
                      </span>
                    </div>
                    @if (showAllocs) {
                      <div class="pl-7 space-y-1">
                        @for (al of item.allocations; track al.recipeName + ':' + (al.mealType || '')) {
                          <div class="flex items-center justify-between gap-2 text-[10px] text-stone-600">
                            <span class="truncate">• <strong>{{ al.recipeName }}</strong>{{ al.mealType ? ' (' + al.mealType + ')' : '' }}</span>
                            <span class="font-black text-stone-800 shrink-0">{{ al.totalTuppers }}× {{ formatQtyNum(al.qtyPerTupper) }} {{ item.unit }}</span>
                          </div>
                        }
                      </div>
                    }
                  </div>
                }
              </section>
            }

            <!-- BLOQUE 3: AGREGAR FRESCO AL SERVIR -->
            @if (freshServeItems().length > 0) {
              <section class="space-y-2">
                <h3 class="text-xs font-black uppercase tracking-wider text-stone-900 flex items-center gap-1.5">
                  <span>🥗</span>
                  <span>Agregar fresco al servir (no cocinar en lote)</span>
                </h3>
                @for (item of freshServeItems(); track item.key) {
                  @let showAllocs = item.allocations.length > 1 || (src.isWeeklyBatch && item.allocations.length > 0);
                  <div class="rounded-2xl border p-3 space-y-2 transition-all"
                    [ngClass]="isChecked(item.key) ? 'bg-emerald-50/40 border-emerald-200' : 'bg-emerald-50/20 border-emerald-200/70'">
                    <div class="flex items-center justify-between gap-3">
                      <div class="flex items-center gap-2.5 min-w-0">
                        <button type="button" (click)="toggleChecked(item.key)"
                          class="w-5 h-5 rounded-md border flex items-center justify-center shrink-0 cursor-pointer"
                          [ngClass]="isChecked(item.key) ? 'bg-emerald-600 border-emerald-600 text-white' : 'bg-white border-stone-300 text-transparent'">
                          <i class="pi pi-check text-[10px]"></i>
                        </button>
                        <div class="min-w-0">
                          <p class="text-xs font-black text-stone-900 truncate" [class.line-through]="isChecked(item.key)" [class.opacity-60]="isChecked(item.key)">
                            {{ item.name }}
                          </p>
                          <p class="text-[10px] font-semibold text-emerald-800">
                            @if (showAllocs) {
                              Agregar fresco en {{ item.totalTuppers }} {{ item.totalTuppers === 1 ? 'comida' : 'comidas' }}
                            } @else {
                              Agrega <strong>{{ item.gramsPerTupper | number:'1.0-0' }} g</strong> al servir cada tupper
                            }
                          </p>
                        </div>
                      </div>
                      <span class="px-2.5 py-1 rounded-xl bg-white border border-emerald-200 text-emerald-900 text-xs font-black shrink-0">
                        Total: {{ item.totalPlanGrams | number:'1.0-0' }} g
                      </span>
                    </div>
                    @if (showAllocs) {
                      <div class="pl-7 space-y-1">
                        @for (al of item.allocations; track al.recipeName + ':' + (al.mealType || '')) {
                          <div class="flex items-center justify-between gap-2 text-[10px] text-emerald-900/80">
                            <span class="truncate">• <strong>{{ al.recipeName }}</strong>{{ al.mealType ? ' (' + al.mealType + ')' : '' }}</span>
                            <span class="font-black text-emerald-900 shrink-0">{{ al.totalTuppers }}× {{ al.gramsPerTupper | number:'1.0-0' }} g</span>
                          </div>
                        }
                      </div>
                    }
                  </div>
                }
              </section>
            }

            <!-- GUÍA RÁPIDA DE CONSERVACIÓN -->
            <section class="rounded-2xl bg-stone-50 border border-stone-200/80 p-3.5 space-y-1.5">
              <p class="text-[10px] font-black uppercase tracking-wider text-stone-600 flex items-center gap-1.5">
                <i class="pi pi-info-circle text-awakin-sun"></i>
                <span>Guía rápida de Meal Prep ({{ days() }} días)</span>
              </p>
              <ol class="text-[11px] text-stone-600 space-y-1 list-decimal list-inside font-medium leading-relaxed">
                <li>Pesa y cocina juntos los ingredientes del bloque <strong>Cocinar en lote</strong>.</li>
                <li>Al terminar, pesa la olla/bandeja cocida en tu balanza e ingrésalo arriba para dividir exacto entre <strong>{{ days() }} tuppers</strong>.</li>
                <li>Deja enfriar la comida antes de cerrar los recipientes herméticos para evitar humedad.</li>
                @if (days() >= 5) {
                  <li><strong>Conservación ({{ days() }} días):</strong> guarda los primeros 3–4 tuppers en nevera y <strong>congela</strong> los días restantes (sácalos a nevera la noche anterior).</li>
                } @else {
                  <li><strong>Conservación:</strong> se mantiene fresco hasta 4 días en nevera en tuppers herméticos.</li>
                }
              </ol>
            </section>

            <!-- PASOS DE LA RECETA SI EXISTEN -->
            @if (src.instructions && src.instructions.length > 0) {
              <section class="space-y-2">
                <button type="button" (click)="showRecipeSteps.set(!showRecipeSteps())"
                  class="w-full flex items-center justify-between px-3.5 py-2.5 rounded-2xl bg-stone-50 border border-stone-200/80 text-xs font-black text-stone-700 cursor-pointer">
                  <span>Ver pasos de preparación ({{ src.instructions.length }})</span>
                  <i class="pi text-[10px]" [ngClass]="showRecipeSteps() ? 'pi-chevron-up' : 'pi-chevron-down'"></i>
                </button>
                @if (showRecipeSteps()) {
                  <ol class="space-y-1.5 pl-1">
                    @for (step of src.instructions; track $index) {
                      <li class="flex items-start gap-2 text-xs text-stone-700 bg-white border border-stone-200/70 rounded-xl p-2.5">
                        <span class="w-5 h-5 rounded-full bg-stone-900 text-amber-400 text-[10px] font-black flex items-center justify-center shrink-0">
                          {{ $index + 1 }}
                        </span>
                        <span class="leading-relaxed">{{ step }}</span>
                      </li>
                    }
                  </ol>
                }
              </section>
            }
          </div>

          <!-- FOOTER -->
          <div class="px-5 py-3.5 border-t border-stone-100 bg-stone-50/70 flex items-center justify-between gap-2 shrink-0">
            <button type="button" (click)="downloadPdf()" [disabled]="isExportingPdf() || items().length === 0"
              class="flex-1 py-2.5 px-3.5 rounded-2xl bg-amber-500 hover:bg-amber-600 text-stone-950 text-xs font-black uppercase tracking-wider flex items-center justify-center gap-1.5 cursor-pointer transition-all disabled:opacity-50 shadow-2xs">
              <i class="pi text-xs" [ngClass]="isExportingPdf() ? 'pi-spin pi-spinner' : 'pi-file-pdf'"></i>
              <span>{{ isExportingPdf() ? 'Generando...' : (pdfFeedback() || 'Descargar PDF') }}</span>
            </button>
            <button type="button" (click)="copyMealPrepSummary()"
              class="py-2.5 px-3.5 rounded-2xl bg-stone-900 hover:bg-stone-800 text-white text-xs font-black uppercase tracking-wider flex items-center justify-center gap-1.5 cursor-pointer transition-all shrink-0">
              <i class="pi text-xs" [ngClass]="copied() ? 'pi-check text-emerald-400' : 'pi-copy'"></i>
              <span>{{ copied() ? 'Copiado' : 'Copiar' }}</span>
            </button>
            <button type="button" (click)="close()"
              class="px-3.5 py-2.5 rounded-2xl bg-white hover:bg-stone-100 border border-stone-200 text-stone-700 text-xs font-black cursor-pointer shrink-0">
              Cerrar
            </button>
          </div>
        </div>
      </div>
    }
  `,
})
export class MealPrepCalculatorModalComponent {
  private athleteService = inject(AthleteService);
  private themeService = inject(ThemeService);

  visible = model<boolean>(false);
  source = input<MealPrepSource | null>(null);

  days = signal<number>(4);
  readonly quickDays = [2, 3, 4, 5, 6, 7];

  selectedWeekDays = signal<number[]>([]);
  checkedKeys = signal<Record<string, boolean>>({});
  actualCookedWeights = signal<Record<string, number | null>>({});
  showRecipeSteps = signal<boolean>(false);
  copied = signal<boolean>(false);
  isExportingPdf = signal<boolean>(false);
  pdfFeedback = signal<string | null>(null);

  constructor() {
    effect(() => {
      // Reiniciar checklist, días por defecto y pesos reales al abrir una comida diferente
      const src = this.source();
      if (src) {
        this.days.set(src.defaultDays ?? (src.isWeeklyBatch ? 1 : 4));
        this.selectedWeekDays.set(src.availableDays ? src.availableDays.map((d) => d.day) : []);
        this.checkedKeys.set({});
        this.actualCookedWeights.set({});
        this.showRecipeSteps.set(false);
      }
    });
  }

  isWeekDaySelected(day: number): boolean {
    return this.selectedWeekDays().includes(day);
  }

  toggleWeekDay(day: number): void {
    const cur = this.selectedWeekDays();
    if (cur.includes(day)) {
      if (cur.length <= 1) return;
      this.selectedWeekDays.set(cur.filter((d) => d !== day));
    } else {
      this.selectedWeekDays.set([...cur, day].sort((a, b) => a - b));
    }
  }

  selectAllWeekDays(): void {
    const avail = this.source()?.availableDays || [];
    this.selectedWeekDays.set(avail.map((d) => d.day));
  }

  selectWeekDayPreset(preset: number[]): void {
    const availSet = new Set((this.source()?.availableDays || []).map((d) => d.day));
    const filtered = preset.filter((d) => availSet.has(d));
    if (filtered.length > 0) this.selectedWeekDays.set(filtered);
  }

  effectiveSubtitle = computed<string | undefined>(() => {
    const src = this.source();
    if (!src) return undefined;
    if (src.isWeeklyBatch && src.availableDays && src.availableDays.length > 1) {
      const sel = this.selectedWeekDays();
      const labels = src.availableDays.filter((d) => sel.includes(d.day)).map((d) => d.short);
      return `Días incluidos: ${labels.join(', ')} (${labels.length} ${labels.length === 1 ? 'día' : 'días'})`;
    }
    return src.subtitle;
  });

  effectiveMacros = computed<{ kcal: number; protein?: number; carbs?: number; fat?: number } | null>(() => {
    const src = this.source();
    if (!src) return null;
    if (src.isWeeklyBatch && src.availableDays && src.availableDays.length > 1) {
      const sel = new Set(this.selectedWeekDays());
      const chosen = src.availableDays.filter((d) => sel.has(d.day));
      if (chosen.length > 0 && chosen.some((d) => (d.kcal || 0) > 0)) {
        const n = chosen.length;
        return {
          kcal: Math.round(chosen.reduce((a, d) => a + (d.kcal || 0), 0) / n),
          protein: Math.round(chosen.reduce((a, d) => a + (d.protein || 0), 0) / n),
          carbs: Math.round(chosen.reduce((a, d) => a + (d.carbs || 0), 0) / n),
          fat: Math.round(chosen.reduce((a, d) => a + (d.fat || 0), 0) / n),
        };
      }
    }
    if (!src.kcalPerDay) return null;
    return {
      kcal: src.kcalPerDay,
      protein: src.proteinPerDay,
      carbs: src.carbsPerDay,
      fat: src.fatPerDay,
    };
  });

  items = computed<ComputedPrepItem[]>(() => {
    const src = this.source();
    const d = Math.max(1, this.days());
    if (!src || !src.ingredients) return [];

    const hasDayFilter = Boolean(src.isWeeklyBatch && src.availableDays && src.availableDays.length > 1);
    const selDaySet = hasDayFilter ? new Set(this.selectedWeekDays()) : null;
    const activeIngredients = selDaySet
      ? src.ingredients.filter((ing) => ing.sourceDay == null || selDaySet.has(ing.sourceDay))
      : src.ingredients;

    // Agrupar ingredientes repetidos por nombre normalizado manteniendo trazabilidad por receta/comida
    const grouped = new Map<
      string,
      {
        base: MealPrepBaseIngredient;
        allocMap: Map<string, { recipeName: string; mealType?: string; count: number; grams: number; qty: number }>;
      }
    >();

    for (const ing of activeIngredients) {
      const normKey = normalizeAscii(ing.name);
      const grams = Number(ing.gramsPerDay || 0);
      const qty = Number(ing.quantityPerDay || 0);
      const recName = (ing.sourceRecipe || src.title || 'Comida').trim();
      const mType = ing.sourceMealType ? String(ing.sourceMealType).trim() : undefined;
      const allocKey = `${normalizeAscii(recName)}::${normalizeAscii(mType || '')}`;

      let entry = grouped.get(normKey);
      if (!entry) {
        entry = {
          base: { ...ing, gramsPerDay: 0, quantityPerDay: 0 },
          allocMap: new Map(),
        };
        grouped.set(normKey, entry);
      }
      entry.base.gramsPerDay += grams;
      entry.base.quantityPerDay += qty;

      const prevAl = entry.allocMap.get(allocKey);
      if (prevAl) {
        prevAl.count += 1;
        prevAl.grams += grams;
        prevAl.qty += qty;
      } else {
        entry.allocMap.set(allocKey, { recipeName: recName, mealType: mType, count: 1, grams, qty });
      }
    }

    return Array.from(grouped.entries()).map(([key, { base: ing, allocMap }]) => {
      const norm = normalizeAscii(ing.name);
      const isRaw = /\b(crudo|cruda|seco|seca)\b/.test(norm);
      const isCooked = /\b(cocido|cocida|hervido|hervida|asado|asada|plancha|horneado|horneada)\b/.test(norm);
      const planState: 'raw' | 'cooked' | 'neutral' = isRaw ? 'raw' : isCooked ? 'cooked' : 'neutral';

      const matchedRule = YIELD_RULES.find((r) => r.re.test(norm));
      const isFresh = FRESH_SERVE_RE.test(norm) && !matchedRule;
      const isDiscrete = ing.mode === 'portions' && !['g', 'gramos', 'ml', 'mililitros'].includes((ing.unit || '').toLowerCase());

      let group: PrepGroup = 'batch_cook';
      if (isFresh) group = 'fresh_serve';
      else if (isDiscrete && !matchedRule) group = 'discrete';

      const totalPlanGrams = Math.round(ing.gramsPerDay * d);
      const totalQty = Math.round(ing.quantityPerDay * d * 100) / 100;

      const allocations: PrepAllocation[] = Array.from(allocMap.values()).map((al) => {
        const alTotalTuppers = Math.max(1, al.count * d);
        const alTotalGrams = Math.round(al.grams * d);
        const alTotalQty = Math.round(al.qty * d * 100) / 100;
        return {
          recipeName: al.recipeName,
          mealType: al.mealType,
          totalTuppers: alTotalTuppers,
          gramsPerTupper: Math.round(al.grams / Math.max(1, al.count)),
          qtyPerTupper: Math.round((al.qty / Math.max(1, al.count)) * 100) / 100,
          totalGrams: alTotalGrams,
          totalQty: alTotalQty,
          shareRatio: totalPlanGrams > 0 ? alTotalGrams / totalPlanGrams : 0,
        };
      });

      const totalTuppers = Math.max(1, allocations.reduce((acc, a) => acc + a.totalTuppers, 0));
      const gramsPerTupper = Math.round(totalPlanGrams / totalTuppers);
      const qtyPerTupper = Math.round((totalQty / totalTuppers) * 100) / 100;

      let estimatedRawTotalG: number | null = null;
      let estimatedCookedTotalG: number | null = null;
      let estimatedCookedPerTupperG: number | null = null;

      if (matchedRule) {
        if (planState === 'raw') {
          estimatedRawTotalG = totalPlanGrams;
          estimatedCookedTotalG = Math.round(totalPlanGrams * matchedRule.factor);
          estimatedCookedPerTupperG = Math.round(estimatedCookedTotalG / totalTuppers);
        } else if (planState === 'cooked') {
          estimatedCookedTotalG = totalPlanGrams;
          estimatedCookedPerTupperG = Math.round(totalPlanGrams / totalTuppers);
          estimatedRawTotalG = Math.round(totalPlanGrams / matchedRule.factor);
        }
      }

      return {
        key,
        name: ing.name,
        group,
        planState,
        yieldFactor: matchedRule?.factor ?? null,
        totalPlanGrams,
        gramsPerDay: Math.round(ing.gramsPerDay),
        gramsPerTupper,
        totalTuppers,
        totalQty,
        qtyPerDay: Math.round(ing.quantityPerDay * 100) / 100,
        qtyPerTupper,
        unit: ing.unit || 'g',
        mode: ing.mode,
        estimatedRawTotalG,
        estimatedCookedTotalG,
        estimatedCookedPerTupperG,
        tip: matchedRule ? `Referencia culinaria: ${matchedRule.label}.` : '',
        allocations,
      };
    });
  });

  batchCookItems = computed(() => this.items().filter((i) => i.group === 'batch_cook'));
  discreteItems = computed(() => this.items().filter((i) => i.group === 'discrete'));
  freshServeItems = computed(() => this.items().filter((i) => i.group === 'fresh_serve'));

  checkedCount = computed(() => {
    const map = this.checkedKeys();
    return this.items().filter((i) => map[i.key]).length;
  });

  setDays(d: number): void {
    this.days.set(Math.max(1, Math.min(14, Math.round(d))));
  }

  changeDays(delta: number): void {
    this.setDays(this.days() + delta);
  }

  isChecked(key: string): boolean {
    return !!this.checkedKeys()[key];
  }

  toggleChecked(key: string): void {
    this.checkedKeys.update((m) => ({ ...m, [key]: !m[key] }));
  }

  resetChecklist(): void {
    this.checkedKeys.set({});
  }

  setActualCookedWeight(key: string, val: any): void {
    const num = val === '' || val === null || val === undefined ? null : Number(val);
    this.actualCookedWeights.update((m) => ({
      ...m,
      [key]: num !== null && Number.isFinite(num) && num > 0 ? num : null,
    }));
  }

  getActualPerTupper(item: ComputedPrepItem): number | null {
    const total = this.actualCookedWeights()[item.key];
    if (!total || total <= 0) return null;
    return Math.round(total / Math.max(1, item.totalTuppers));
  }

  getActualForAllocation(itemKey: string, al: PrepAllocation): number | null {
    const total = this.actualCookedWeights()[itemKey];
    if (!total || total <= 0 || al.shareRatio <= 0) return null;
    return Math.round((total * al.shareRatio) / Math.max(1, al.totalTuppers));
  }

  formatQtyNum(val: number): string {
    return Number.isInteger(val) ? String(val) : String(Math.round(val * 100) / 100);
  }

  async copyMealPrepSummary(): Promise<void> {
    const src = this.source();
    if (!src) return;
    const d = this.days();
    const lines: string[] = [
      `🍱 MEAL PREP AWAKIN · ${src.title}`,
      `Cantidad: ${d} ${d === 1 ? 'día / tupper' : 'días / tuppers'}`,
      '',
    ];

    if (this.batchCookItems().length > 0) {
      lines.push('🔥 COCINAR EN LOTE:');
      for (const it of this.batchCookItems()) {
        const exact = this.getActualPerTupper(it);
        const extra = exact
          ? ` → Sirve ${exact} g/tupper (peso real)`
          : it.estimatedCookedPerTupperG
            ? ` → ≈ ${it.estimatedCookedPerTupperG} g cocido/tupper`
            : ` → ${it.gramsPerTupper} g/tupper`;
        lines.push(`- ${it.name}: ${it.totalPlanGrams} g total${extra}`);
        if (it.allocations.length > 1 || src.isWeeklyBatch) {
          for (const al of it.allocations) {
            const realAl = this.getActualForAllocation(it.key, al);
            lines.push(
              `   • ${al.recipeName}${al.mealType ? ` (${al.mealType})` : ''}: ${al.totalTuppers}× ${al.gramsPerTupper} g${realAl ? ` → Real: ${realAl} g/tupper` : ''}`
            );
          }
        }
      }
      lines.push('');
    }

    if (this.discreteItems().length > 0) {
      lines.push('🥚 UNIDADES / PORCIONES:');
      for (const it of this.discreteItems()) {
        lines.push(`- ${it.name}: ${this.formatQtyNum(it.totalQty)} ${it.unit} (${this.formatQtyNum(it.qtyPerDay)} ${it.unit}/día)`);
      }
      lines.push('');
    }

    if (this.freshServeItems().length > 0) {
      lines.push('🥗 AGREGAR FRESCO AL SERVIR:');
      for (const it of this.freshServeItems()) {
        lines.push(`- ${it.name}: ${it.gramsPerDay} g al servir (Total ${d}d: ${it.totalPlanGrams} g)`);
      }
    }

    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      this.copied.set(true);
      setTimeout(() => this.copied.set(false), 2500);
    } catch {
      // Fallback silencioso
    }
  }

  private buildPdfBranding(): ShoppingListPdfBranding {
    const athlete = this.athleteService.currentAthlete();
    const kin: any = this.themeService.activeKin() || athlete?.kin || null;

    const coachNamesSet = new Set<string>();
    const headCoach = (kin?.head_coach_name || '').trim();
    if (headCoach) coachNamesSet.add(headCoach);

    if (Array.isArray(kin?.instructors)) {
      for (const inst of kin.instructors) {
        const full = `${inst?.first_name || ''} ${inst?.last_name || ''}`.trim();
        const label = full || (inst?.username ? `@${inst.username}` : '');
        if (label) coachNamesSet.add(label);
      }
    }

    const athleteFullName =
      `${athlete?.first_name || ''} ${athlete?.last_name || ''}`.trim() ||
      athlete?.username ||
      null;

    return {
      kinName: kin?.team_name || null,
      kinLogoUrl: kin?.team_logo_url || null,
      intakeIconUrl: kin?.intake_icon_url || '/icons/intake-active.png',
      mealsBannerUrl: kin?.meals_banner_url || kin?.header_image_url || null,
      primaryColor: kin?.primary_color || this.themeService.kinPrimaryColor() || '#F59E0B',
      secondaryColor: kin?.secondary_color || this.themeService.kinSecondaryColor() || '#10B981',
      coachNames: Array.from(coachNamesSet),
      athleteName: athleteFullName,
    };
  }

  async downloadPdf(): Promise<void> {
    const src = this.source();
    if (!src || this.items().length === 0 || this.isExportingPdf()) return;

    this.isExportingPdf.set(true);
    try {
      const branding = this.buildPdfBranding();
      const hasDayFilter = Boolean(src.isWeeklyBatch && src.availableDays && src.availableDays.length > 1);
      const selDaySet = hasDayFilter ? new Set(this.selectedWeekDays()) : null;
      const filteredPhotos = selDaySet
        ? (src.photoItems || []).filter((p) => p.sourceDay == null || selDaySet.has(p.sourceDay))
        : src.photoItems;
      const em = this.effectiveMacros();

      const doc = await generateMealPrepPdf(
        {
          title: src.title,
          subtitle: this.effectiveSubtitle(),
          days: this.days(),
          isWeeklyBatch: src.isWeeklyBatch,
          kcalPerDay: em?.kcal ?? src.kcalPerDay,
          proteinPerDay: em?.protein ?? src.proteinPerDay,
          carbsPerDay: em?.carbs ?? src.carbsPerDay,
          fatPerDay: em?.fat ?? src.fatPerDay,
          instructions: src.instructions,
          photoItems: filteredPhotos,
          items: this.items().map((it) => ({
            name: it.name,
            group: it.group,
            planState: it.planState,
            totalPlanGrams: it.totalPlanGrams,
            gramsPerDay: it.gramsPerDay,
            totalTuppers: it.totalTuppers,
            totalQty: it.totalQty,
            qtyPerDay: it.qtyPerDay,
            unit: it.unit,
            mode: it.mode,
            estimatedRawTotalG: it.estimatedRawTotalG,
            estimatedCookedTotalG: it.estimatedCookedTotalG,
            estimatedCookedPerTupperG: it.estimatedCookedPerTupperG,
            actualCookedTotalG: this.actualCookedWeights()[it.key] ?? null,
            actualPerTupperG: this.getActualPerTupper(it),
            tip: it.tip,
            checked: this.isChecked(it.key),
            allocations: it.allocations.map((al) => ({
              recipeName: al.recipeName,
              mealType: al.mealType,
              totalTuppers: al.totalTuppers,
              gramsPerTupper: al.gramsPerTupper,
              qtyPerTupper: al.qtyPerTupper,
              totalGrams: al.totalGrams,
              totalQty: al.totalQty,
              actualPerTupperG: this.getActualForAllocation(it.key, al),
            })),
          })),
        },
        branding
      );

      const slug = (src.title || 'meal-prep')
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '')
        .slice(0, 40);
      const fileName = `meal-prep-${slug || 'guia'}-${Date.now()}.pdf`;
      const blob = doc.output('blob');

      const isMobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent || '');
      if ('showSaveFilePicker' in window && !isMobile) {
        try {
          const handle = await (window as any).showSaveFilePicker({
            suggestedName: fileName,
            types: [{ description: 'Documento PDF (*.pdf)', accept: { 'application/pdf': ['.pdf'] } }],
          });
          const writable = await handle.createWritable();
          await writable.write(blob);
          await writable.close();
          this.pdfFeedback.set('¡PDF guardado!');
          setTimeout(() => this.pdfFeedback.set(null), 2600);
          return;
        } catch (pickerErr: any) {
          if (pickerErr?.name === 'AbortError') return;
        }
      }

      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = fileName;
      a.rel = 'noopener';
      document.body.appendChild(a);
      a.click();
      setTimeout(() => {
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
      }, 500);

      this.pdfFeedback.set('¡PDF listo!');
      setTimeout(() => this.pdfFeedback.set(null), 2600);
    } catch (e) {
      console.error('Error generando PDF de Meal Prep:', e);
    } finally {
      this.isExportingPdf.set(false);
    }
  }

  close(): void {
    this.visible.set(false);
  }
}
