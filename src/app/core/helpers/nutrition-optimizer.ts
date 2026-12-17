/**
 * NUTRITION OPTIMIZER CORE (Zero-Dependency Engine)
 * Basado en CORE_OPTIMIZADOR_CALCULADORA.md
 */

import { DishItem, DishIngredient, LooseIngredientItem, MenuPlan } from '../../features/intake/models/intake.models';

export interface Macros {
  protein: number;
  carbs: number;
  fat: number;
  calories: number;
}

export interface OptimizationTargetRange {
  min: number;
  max: number;
}

export interface OptimizationTargets {
  protein: OptimizationTargetRange;
  carbs: OptimizationTargetRange;
  fat: OptimizationTargetRange;
}

export interface Ingredient {
  id: string;
  name: string;
  protein: number;
  carbs: number;
  fats: number;
  calories: number;
  unit?: string;
  serving_size?: number;
  unit_weight_grams?: number;
}

export interface RecipeIngredientItem {
  id?: string;
  ingredient_id?: string;
  quantity: number;
  mode?: 'g' | 'portions';
  ingredient?: Ingredient;
  sub_dish?: {
    id: string;
    total_protein: number;
    total_carbs: number;
    total_fats: number;
    total_calories: number;
    total_weight_grams?: number;
    portions?: number;
  };
}

export type MacroSourceCategory = 'protein' | 'carbs' | 'fat' | 'neutral';

// ==========================================
// 1. CÁLCULO BASE DE MACROS Y UNIDADES
// ==========================================

/**
 * Convierte un número decimal a representación de fracción culinaria (ej: 0.5 -> "1/2", 1.5 -> "1 1/2", 2.25 -> "2 1/4").
 * NUNCA retorna decimales.
 */
export function toFraction(val: number): string {
  if (val <= 0 || isNaN(val)) return '0';

  const whole = Math.floor(val);
  const frac = val - whole;

  let fracStr = '';
  if (frac < 0.08) {
    fracStr = '';
  } else if (frac < 0.2) {
    fracStr = '1/8';
  } else if (frac < 0.29) {
    fracStr = '1/4';
  } else if (frac < 0.42) {
    fracStr = '1/3';
  } else if (frac < 0.58) {
    fracStr = '1/2';
  } else if (frac < 0.71) {
    fracStr = '2/3';
  } else if (frac < 0.88) {
    fracStr = '3/4';
  } else {
    return String(whole + 1);
  }

  if (whole === 0) {
    return fracStr || '1';
  }

  return fracStr ? `${whole} ${fracStr}` : String(whole);
}

/**
 * Formatea una cantidad respetando:
 * - Gramos / ml: SIEMPRE enteros, nunca decimales (ej: "150 g").
 * - Porciones / unidades discretas: SIEMPRE fracciones o enteros, NUNCA decimales (ej: "1 1/2 porciones", "2 huevos", "1/2 unidad").
 */
export function formatQuantity(quantity: number, unit?: string, mode?: string): string {
  const qty = Number(quantity) || 0;
  const cleanUnit = (unit || '').toLowerCase().trim();
  const cleanMode = (mode || '').toLowerCase().trim();

  const isGrams =
    cleanMode !== 'portions' &&
    (cleanUnit === 'g' ||
      cleanUnit === 'gramos' ||
      cleanUnit === 'ml' ||
      cleanUnit === 'mililitros' ||
      cleanMode === 'g');

  if (isGrams) {
    const rounded = Math.round(qty);
    const displayUnit = cleanUnit === 'ml' || cleanUnit === 'mililitros' ? 'ml' : 'g';
    return `${rounded > 0 ? rounded : 1} ${displayUnit}`;
  }

  // Porciones / Unidades discretas
  const frac = toFraction(qty);
  const displayUnit = unit && !isGramUnitType(unit) ? unit : 'porción';
  return `${frac} ${displayUnit}`;
}

const isGramUnitType = (unit?: string): boolean => {
  const cleanUnit = String(unit || '').toLowerCase().trim();
  return (
    cleanUnit === 'g' ||
    cleanUnit === 'gramos' ||
    cleanUnit === 'ml' ||
    cleanUnit === 'mililitros'
  );
};

const getEffectiveUnitWeight = (ingredient: Ingredient): number => {
  const rawUnitWeight = Number(ingredient.unit_weight_grams);
  if (rawUnitWeight > 1 || (rawUnitWeight > 0 && Number(ingredient.calories || 0) <= 15)) {
    return rawUnitWeight;
  }
  return 100;
};

const getGramsPerServing = (ingredient: Ingredient): number => {
  const isGramUnit = isGramUnitType(ingredient.unit);
  const servingSize = Number(ingredient.serving_size);
  if (isGramUnit) {
    return servingSize > 0 ? servingSize : 100;
  }
  return getEffectiveUnitWeight(ingredient) * (servingSize > 0 ? servingSize : 1);
};

export const getGramsForQuantity = (
  ingredient: Ingredient | undefined,
  quantity: number,
  mode: string | undefined
): number => {
  if (!ingredient) return 0;
  const qty = Number(quantity) || 0;
  const isGramUnit = isGramUnitType(ingredient.unit);

  if (mode === 'g') {
    return qty;
  }

  // Si el modo es portions (o el ingrediente no es g/ml)
  if (mode === 'portions' || !isGramUnit) {
    if (isGramUnit) {
      const servingSize = Number(ingredient.serving_size) || 100;
      return qty * servingSize;
    }
    // Para unidades discretas (porcion, unidad, huevo, etc.), unit_weight_grams es el peso en gramos de 1 porcion/unidad
    return qty * getEffectiveUnitWeight(ingredient);
  }

  return qty;
};

export const calculateIngredientMacros = (
  ingredient: Ingredient,
  quantity: number,
  mode: string | undefined
): Macros => {
  // Gramos totales que representa la cantidad solicitada
  const grams = getGramsForQuantity(ingredient, quantity, mode);
  const gramsPerServing = getGramsPerServing(ingredient);
  const multiplier = gramsPerServing > 0 ? grams / gramsPerServing : grams / 100;

  return {
    protein: (ingredient.protein || 0) * multiplier,
    carbs: (ingredient.carbs || 0) * multiplier,
    fat: (ingredient.fats || 0) * multiplier,
    calories: (ingredient.calories || 0) * multiplier,
  };
};

export const getPrimaryMacroSource = (p100: number, c100: number, f100: number): MacroSourceCategory => {
  const totalMacros = p100 + c100 + f100;
  if (totalMacros < 1.5) return 'neutral';

  if (f100 > p100 && f100 > c100) return 'fat';
  if (p100 > c100 && p100 > f100) return 'protein';
  if (c100 > p100 && c100 > f100) return 'carbs';

  const kcalP = p100 * 4;
  const kcalC = c100 * 4;
  const kcalF = f100 * 9;
  if (kcalF >= kcalP && kcalF >= kcalC) return 'fat';
  if (kcalP >= kcalC && kcalP >= kcalF) return 'protein';
  return 'carbs';
};

// ==========================================
// 2. MOTOR DEL OPTIMIZADOR
// ==========================================

const getItemKey = (req: any, fallbackIdx?: number): string => {
  return (
    req.ingredient_id ||
    req.id ||
    req.ingredient?.id ||
    (req.ingredient?.name ? `name_${req.ingredient.name}` : null) ||
    (fallbackIdx !== undefined ? `item_${fallbackIdx}` : 'unknown')
  );
};

export const getMacrosPer100g = (ingredient: Ingredient): Macros => {
  const gramsPerServing = getGramsPerServing(ingredient);
  const factor = 100 / (gramsPerServing > 0 ? gramsPerServing : 100);
  return {
    protein: (ingredient.protein || 0) * factor,
    carbs: (ingredient.carbs || 0) * factor,
    fat: (ingredient.fats || 0) * factor,
    calories: (ingredient.calories || 0) * factor,
  };
};

const getItemMacrosPer100g = (req: RecipeIngredientItem): Macros => {
  if (req.ingredient) {
    return getMacrosPer100g(req.ingredient);
  }
  if (req.sub_dish) {
    const totalW = Number(req.sub_dish.total_weight_grams) || 0;
    const portions = Number(req.sub_dish.portions) || 1;
    const effectiveTotalW = totalW > 0 ? totalW : portions * 100;
    const factor = 100 / effectiveTotalW;
    return {
      protein: (Number(req.sub_dish.total_protein) || 0) * factor,
      carbs: (Number(req.sub_dish.total_carbs) || 0) * factor,
      fat: (Number(req.sub_dish.total_fats) || 0) * factor,
      calories: (Number(req.sub_dish.total_calories) || 0) * factor,
    };
  }
  return { protein: 0, carbs: 0, fat: 0, calories: 0 };
};

const getItemInitialGrams = (req: RecipeIngredientItem): number => {
  const qty = Number(req.quantity) || 0;
  let grams = qty;

  if (req.ingredient) {
    if (req.mode === 'portions') {
      grams = getGramsForQuantity(req.ingredient, qty, req.mode);
    }
  } else if (req.sub_dish) {
    if (req.mode === 'portions') {
      const totalW = Number(req.sub_dish.total_weight_grams) || 0;
      const portions = Number(req.sub_dish.portions) || 1;
      const portionGrams = totalW > 0 ? totalW / portions : 100;
      grams = qty * portionGrams;
    }
  }

  // Heurística de punto inicial si la cantidad es 0
  if (grams <= 0) {
    const m = getItemMacrosPer100g(req);
    const cat = getPrimaryMacroSource(m.protein, m.carbs, m.fat);
    if (cat === 'fat') grams = m.fat > 50 ? 15 : 40;
    else if (cat === 'protein') grams = 120;
    else if (cat === 'carbs') grams = 80;
    else grams = 30;
  }

  return grams;
};

type CulinaryElasticityRole = 'structural' | 'neutral' | 'lever' | 'standard';

const normalizeTextForRole = (raw?: string): string =>
  String(raw || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();

/**
 * Clasifica el rol culinario de un ingrediente para definir cuánto puede desviarse
 * del factor de escala global (S) de la receta sin romper su viabilidad culinaria.
 * - structural: tortillas, pan, wraps, masas, bases -> muy pegado a S (nunca 5g de tortilla)
 * - neutral: especias, sal, vegetales de muy bajas kcal -> escala de forma natural con S
 * - lever: ajustadores puros/flexibles (claras, whey, aceite, pechuga, arroz, avena, etc.) -> margen moderado
 * - standard: huevos enteros, bacon, quesos, frutas, etc. -> margen equilibrado
 */
const classifyCulinaryRole = (name: string | undefined, category: MacroSourceCategory): CulinaryElasticityRole => {
  if (category === 'neutral') return 'neutral';
  const n = normalizeTextForRole(name);

  if (
    /\b(tortilla|wrap|pan\b|panes|pita|arepa|bagel|masa|tostada|galleta|crepe|pancake|waffle|croissant|brioche|bolillo|taco|pizza|base\b|hoja de arroz|panqueque|english muffin|muffin)\b/.test(
      n
    )
  ) {
    return 'structural';
  }

  if (
    /\b(clara|claras|whey|proteina|isolate|aislado|caseina|aceite|mantequilla|ghee|aguacate|palta|nuez|nueces|almendra|mani|cacahuate|pechuga|pavo|atun|arroz|avena|pasta|fideo|papa|patata|camote|boniato|batata|yuca|quinoa|quinua|miel|azucar|yogurt griego|yogur griego|skyr)\b/.test(
      n
    )
  ) {
    return 'lever';
  }

  return 'standard';
};

const getRoleBoundsAroundScale = (
  role: CulinaryElasticityRole,
  globalScale: number
): { min: number; max: number; propPenalty: number } => {
  switch (role) {
    case 'structural':
      return {
        min: Math.max(0.55, globalScale * 0.75),
        max: Math.min(2.5, globalScale * 1.3),
        propPenalty: 18,
      };
    case 'neutral':
      return {
        min: Math.max(0.5, globalScale * 0.85),
        max: Math.min(2.5, globalScale * 1.2),
        propPenalty: 25,
      };
    case 'lever':
      return {
        min: Math.max(0.45, globalScale * 0.55),
        max: Math.min(3.0, globalScale * 1.65),
        propPenalty: 4,
      };
    case 'standard':
    default:
      return {
        min: Math.max(0.5, globalScale * 0.65),
        max: Math.min(2.75, globalScale * 1.45),
        propPenalty: 9,
      };
  }
};

export const optimizeRecipeMacros = (
  ingredients: RecipeIngredientItem[],
  targets: OptimizationTargets
): Record<string, number> => {
  if (!ingredients || ingredients.length === 0) return {};

  interface ProcessedItem {
    req: RecipeIngredientItem;
    key: string;
    initialGrams: number;
    macros100g: Macros;
    pPerG: number;
    cPerG: number;
    fPerG: number;
    baseP: number;
    baseC: number;
    baseF: number;
    category: MacroSourceCategory;
    role: CulinaryElasticityRole;
  }

  const items: ProcessedItem[] = ingredients
    .filter((req) => req.ingredient || req.sub_dish)
    .map((req, idx) => {
      const key = getItemKey(req, idx);
      const initialGrams = getItemInitialGrams(req);
      const macros100g = getItemMacrosPer100g(req);
      const category = getPrimaryMacroSource(macros100g.protein, macros100g.carbs, macros100g.fat);
      const pPerG = macros100g.protein / 100;
      const cPerG = macros100g.carbs / 100;
      const fPerG = macros100g.fat / 100;
      const role = classifyCulinaryRole(req.ingredient?.name, category);

      return {
        req,
        key,
        initialGrams,
        macros100g,
        pPerG,
        cPerG,
        fPerG,
        baseP: initialGrams * pPerG,
        baseC: initialGrams * cPerG,
        baseF: initialGrams * fPerG,
        category,
        role,
      };
    });

  if (items.length === 0) return {};

  const minP = Math.max(0, Number(targets.protein?.min) || 0);
  const maxP = Math.max(minP, Number(targets.protein?.max) || minP);
  const minC = Math.max(0, Number(targets.carbs?.min) || 0);
  const maxC = Math.max(minC, Number(targets.carbs?.max) || minC);
  const minF = Math.max(0, Number(targets.fat?.min) || 0);
  const maxF = Math.max(minF, Number(targets.fat?.max) || minF);

  const targetP = (minP + maxP) / 2;
  const targetC = (minC + maxC) / 2;
  const targetF = (minF + maxF) / 2;

  // Totales de la receta original
  let baseTotalP = 0;
  let baseTotalC = 0;
  let baseTotalF = 0;
  for (const it of items) {
    baseTotalP += it.baseP;
    baseTotalC += it.baseC;
    baseTotalF += it.baseF;
  }

  // Si la receta original ya cumple exactamente el rango objetivo, no distorsionar nada
  const origFits =
    baseTotalP >= minP &&
    baseTotalP <= maxP &&
    baseTotalC >= minC &&
    baseTotalC <= maxC &&
    baseTotalF >= minF &&
    baseTotalF <= maxF;

  let itemFactors: number[];

  if (origFits) {
    itemFactors = items.map(() => 1.0);
  } else {
    const baseTotalKcal = baseTotalP * 4 + baseTotalC * 4 + baseTotalF * 9;
    const targetKcal = targetP * 4 + targetC * 4 + targetF * 9;
    const minKcal = minP * 4 + minC * 4 + minF * 9;
    const maxKcal = maxP * 4 + maxC * 4 + maxF * 9;

    // Paso 1: Dominancia energética por CALORÍAS (C*4 vs G*9), no por gramos
    const carbKcal0 = baseTotalC * 4;
    const fatKcal0 = baseTotalF * 9;
    const dominantEnergy: 'carbs' | 'fat' = carbKcal0 >= fatKcal0 ? 'carbs' : 'fat';
    const secondaryEnergy: 'carbs' | 'fat' = dominantEnergy === 'carbs' ? 'fat' : 'carbs';

    // Paso 2: Ancla de Escala Global inteligente (basada en calorías para evitar explosiones en recetas bajas en proteína)
    const kcalScale = baseTotalKcal > 1 ? targetKcal / baseTotalKcal : 1.0;
    const globalScale = Math.min(2.5, Math.max(0.45, kcalScale));

    // Límites culinarios alrededor de S (protege estructurales como tortillas/pan y evita ingredientes en 0g/5g)
    const bounds = items.map((it) => getRoleBoundsAroundScale(it.role, globalScale));
    const itemMeta = items.map((it) => {
      const baseKcal = it.baseP * 4 + it.baseC * 4 + it.baseF * 9;
      const pPurity = baseKcal > 0.1 ? (it.baseP * 4) / baseKcal : 0;
      const flexWeight = it.role === 'lever' ? 1.35 : it.role === 'structural' ? 0.55 : it.role === 'neutral' ? 0.2 : 1.0;
      return { baseKcal, pPurity, flexWeight };
    });

    // Todos los ingredientes parten en proporción 100% fiel a la receta original (escala S)
    itemFactors = items.map(() => globalScale);

    const calcTotals = () => {
      let p = 0;
      let c = 0;
      let f = 0;
      for (let i = 0; i < items.length; i++) {
        p += itemFactors[i] * items[i].baseP;
        c += itemFactors[i] * items[i].baseC;
        f += itemFactors[i] * items[i].baseF;
      }
      return { p, c, f, kcal: p * 4 + c * 4 + f * 9 };
    };

    const adjustEnergyGroup = (group: 'carbs' | 'fat', deltaKcal: number): number => {
      if (Math.abs(deltaKcal) < 3) return deltaKcal;
      const groupIndices: number[] = [];
      let totalWeightedKcal = 0;
      for (let i = 0; i < items.length; i++) {
        if (items[i].category === group && itemMeta[i].baseKcal > 0.5) {
          const canMove = deltaKcal > 0 ? itemFactors[i] < bounds[i].max - 1e-4 : itemFactors[i] > bounds[i].min + 1e-4;
          if (canMove) {
            groupIndices.push(i);
            totalWeightedKcal += itemMeta[i].baseKcal * itemMeta[i].flexWeight;
          }
        }
      }
      if (!groupIndices.length || totalWeightedKcal <= 0.1) return deltaKcal;

      let appliedKcal = 0;
      for (const i of groupIndices) {
        const share = (itemMeta[i].baseKcal * itemMeta[i].flexWeight) / totalWeightedKcal;
        const targetItemDeltaKcal = deltaKcal * share;
        const deltaFactor = targetItemDeltaKcal / itemMeta[i].baseKcal;
        const prev = itemFactors[i];
        const next = Math.min(bounds[i].max, Math.max(bounds[i].min, prev + deltaFactor));
        itemFactors[i] = next;
        appliedKcal += (next - prev) * itemMeta[i].baseKcal;
      }
      return deltaKcal - appliedKcal;
    };

    // Paso 3: Bucle iterativo (4 pasadas) — Proteína primero -> Energía dominante -> Energía secundaria
    // Absorbe automáticamente el efecto dominó de ingredientes mixtos (huevos, bacon, avena, tortilla)
    for (let pass = 0; pass < 4; pass++) {
      // 3a. Ajustar proteína priorizando fuentes magras (claras, pechuga, whey, atún)
      const tBeforeP = calcTotals();
      const desiredP = tBeforeP.p < minP ? minP : tBeforeP.p > maxP ? maxP : pass === 0 ? targetP : tBeforeP.p;
      const deltaP = desiredP - tBeforeP.p;

      if (Math.abs(deltaP) > 0.3) {
        const pIndices: number[] = [];
        let totalPWeight = 0;
        for (let i = 0; i < items.length; i++) {
          if (items[i].baseP > 0.2 && (items[i].category === 'protein' || itemMeta[i].pPurity >= 0.3)) {
            const canMove = deltaP > 0 ? itemFactors[i] < bounds[i].max - 1e-4 : itemFactors[i] > bounds[i].min + 1e-4;
            if (canMove) {
              pIndices.push(i);
              // Prioridad fuerte a fuentes proteicas magras (alta pureza proteica)
              totalPWeight += items[i].baseP * (0.4 + itemMeta[i].pPurity * 1.6) * itemMeta[i].flexWeight;
            }
          }
        }
        if (pIndices.length && totalPWeight > 0.05) {
          for (const i of pIndices) {
            const w = items[i].baseP * (0.4 + itemMeta[i].pPurity * 1.6) * itemMeta[i].flexWeight;
            const shareDeltaP = deltaP * (w / totalPWeight);
            const deltaFactor = shareDeltaP / items[i].baseP;
            itemFactors[i] = Math.min(bounds[i].max, Math.max(bounds[i].min, itemFactors[i] + deltaFactor));
          }
        }
      }

      // 3b. Si sobra o falta energía respecto a la meta calórica, ajustar proporcionalmente el grupo dominante primero
      const tAfterP = calcTotals();
      let deltaKcal = 0;
      if (tAfterP.kcal > maxKcal) deltaKcal = maxKcal - tAfterP.kcal;
      else if (tAfterP.kcal < minKcal) deltaKcal = minKcal - tAfterP.kcal;
      else deltaKcal = (targetKcal - tAfterP.kcal) * 0.5;

      if (Math.abs(deltaKcal) > 5) {
        const remAfterDom = adjustEnergyGroup(dominantEnergy, deltaKcal);
        // Si el grupo dominante llegó a su límite culinario, repartir el remanente al grupo energético secundario
        if (Math.abs(remAfterDom) > 10) {
          adjustEnergyGroup(secondaryEnergy, remAfterDom);
        }
      }
    }

    // Paso 4: Refinamiento fino regularizado (absorbe desviaciones residuales de P/C/G respetando límites culinarios)
    const wP = 2.0;
    const wC = 1.1;
    const wF = 2.0;
    let lr = 0.05;
    for (let iter = 0; iter < 180; iter++) {
      const t = calcTotals();
      const errP = t.p < minP ? t.p - minP : t.p > maxP ? t.p - maxP : 0;
      const errC = t.c < minC ? t.c - minC : t.c > maxC ? t.c - maxC : 0;
      const errF = t.f < minF ? t.f - minF : t.f > maxF ? t.f - maxF : 0;

      if (Math.abs(errP) < 0.1 && Math.abs(errC) < 0.1 && Math.abs(errF) < 0.1) {
        break;
      }

      for (let i = 0; i < items.length; i++) {
        const it = items[i];
        const b = bounds[i];
        const macroGrad = wP * errP * it.baseP + wC * errC * it.baseC + wF * errF * it.baseF;
        const denom = it.baseP * it.baseP + it.baseC * it.baseC + it.baseF * it.baseF + 8;
        const propGrad = b.propPenalty * (itemFactors[i] - globalScale);
        itemFactors[i] -= lr * (macroGrad / denom + 0.012 * propGrad);
        itemFactors[i] = Math.min(b.max, Math.max(b.min, itemFactors[i]));
      }
      lr *= 0.995;
    }

    // Paso 5: Cierre calórico inteligente (Opción 2 — Smart Gap Split + Proporción natural del plato)
    // Si un macro (C o G) está corto y el otro ya está cubierto/pasado, destina 75% al macro con déficit
    // y 25% al otro; si ambos van en la misma dirección, reparte según la proporción energética natural
    // de la receta original (con piso del 20% para evitar cantidades absurdas), siempre dentro de límites culinarios.
    const tFinal = calcTotals();
    const finalDeltaKcal = targetKcal - tFinal.kcal;
    if (Math.abs(finalDeltaKcal) > 6) {
      const carbGapKcal = (targetC - tFinal.c) * 4;
      const fatGapKcal = (targetF - tFinal.f) * 9;
      const totalNonProtKcal0 = carbKcal0 + fatKcal0;
      const naturalCarbShare =
        totalNonProtKcal0 > 1 ? Math.min(0.8, Math.max(0.2, carbKcal0 / totalNonProtKcal0)) : 0.5;

      let carbShare = naturalCarbShare;
      if (finalDeltaKcal > 0) {
        if (fatGapKcal > 5 && carbGapKcal <= 0) carbShare = 0.25;
        else if (carbGapKcal > 5 && fatGapKcal <= 0) carbShare = 0.75;
      } else {
        if (carbGapKcal < -5 && fatGapKcal >= 0) carbShare = 0.75;
        else if (fatGapKcal < -5 && carbGapKcal >= 0) carbShare = 0.25;
      }

      const remC = adjustEnergyGroup('carbs', finalDeltaKcal * carbShare);
      const remF = adjustEnergyGroup('fat', finalDeltaKcal * (1 - carbShare));

      if (Math.abs(remC) > 6) {
        adjustEnergyGroup('fat', remC);
      }
      if (Math.abs(remF) > 6) {
        adjustEnergyGroup('carbs', remF);
      }
    }
  }

  // Fase 4: Conversión final con garantía de cantidad culinaria viable
  const finalQuantities: Record<string, number> = {};

  items.forEach((it, idx) => {
    const factor = itemFactors[idx];
    const scaledGrams = it.initialGrams * factor;

    if (it.req.mode === 'portions') {
      let portionGrams = 100;
      if (it.req.ingredient) {
        portionGrams = getGramsForQuantity(it.req.ingredient, 1, 'portions') || 100;
      } else if (it.req.sub_dish) {
        const totalW = Number(it.req.sub_dish.total_weight_grams) || 0;
        const portions = Number(it.req.sub_dish.portions) || 1;
        portionGrams = totalW > 0 ? totalW / portions : 100;
      }

      let portionsVal = portionGrams > 0 ? scaledGrams / portionGrams : scaledGrams;
      portionsVal = Math.round(portionsVal * 10) / 10;
      if (portionsVal < 0.25) portionsVal = 0.25;
      finalQuantities[it.key] = portionsVal;
    } else {
      let gramsVal = Math.round(scaledGrams);
      if (gramsVal < 1) gramsVal = 1;
      finalQuantities[it.key] = gramsVal;
    }
  });

  return finalQuantities;
};

// ==========================================
// 3. RECÁLCULO COMPLETO DEL PLATO
// ==========================================

export const recalculatePlateTotals = (
  ingredients: RecipeIngredientItem[],
  quantities: Record<string, number>
) => {
  let p = 0;
  let c = 0;
  let f = 0;
  let weight = 0;

  ingredients.forEach((req, idx) => {
    const key = getItemKey(req, idx);
    const qty = quantities[key] !== undefined ? quantities[key] : req.quantity;

    if (req.ingredient) {
      const grams = getGramsForQuantity(req.ingredient, qty, req.mode);
      const m = calculateIngredientMacros(req.ingredient, grams, 'g');
      p += m.protein;
      c += m.carbs;
      f += m.fat;
      weight += grams;
    }
  });

  const calories = Math.round(p) * 4 + Math.round(c) * 4 + Math.round(f) * 9;

  return {
    total_protein: Math.round(p * 10) / 10,
    total_carbs: Math.round(c * 10) / 10,
    total_fats: Math.round(f * 10) / 10,
    total_calories: calories,
    total_weight_grams: Math.round(weight),
  };
};

// =========================================================
// 4. HELPERS DE INTEGRACIÓN CON MODELOS INTAKE (DishItem / MenuPlan)
// =========================================================

export function calculateLooseIngredientMacros(li: LooseIngredientItem): Macros {
  return calculateIngredientMacros(
    {
      id: li.ingredientId || li.id,
      name: li.name,
      calories: Number(li.calories) || 0,
      protein: Number(li.protein) || 0,
      carbs: Number(li.carbs) || 0,
      fats: Number(li.fats) || 0,
      unit: li.unit,
      serving_size: Number(li.servingSize) || 100,
      unit_weight_grams: li.unitWeightGrams != null ? Number(li.unitWeightGrams) : undefined,
    },
    Number(li.quantity) || 0,
    li.mode
  );
}

export function calculateDishMacrosFromIngredients(ingredients: DishIngredient[]): Macros {
  let calories = 0;
  let protein = 0;
  let carbs = 0;
  let fat = 0;

  for (const ing of ingredients) {
    const m = calculateIngredientMacros(
      {
        id: ing.ingredient_id || ing.id || '',
        name: ing.name,
        calories: Number(ing.calories) || 0,
        protein: Number(ing.protein) || 0,
        carbs: Number(ing.carbs) || 0,
        fats: Number(ing.fats) || 0,
        unit: ing.unit,
        serving_size: Number(ing.serving_size) || 100,
        unit_weight_grams: ing.unit_weight_grams != null ? Number(ing.unit_weight_grams) : undefined,
      },
      Number(ing.quantity) || 0,
      ing.mode
    );
    calories += m.calories;
    protein += m.protein;
    carbs += m.carbs;
    fat += m.fat;
  }

  return { calories, protein, carbs, fat };
}

/**
 * Optimiza las cantidades de un DishItem si isOptimizerActive es true
 * y cuenta con optimizerTargets especificados.
 */
export function applyOptimizationToDish(dish: DishItem): DishItem {
  if (!dish.isOptimizerActive || !dish.optimizerTargets) {
    return dish;
  }

  const targets = dish.optimizerTargets;
  if (!targets.protein || !targets.carbs || !targets.fat) {
    return dish;
  }

  if (!dish.ingredients || dish.ingredients.length === 0) {
    return dish;
  }

  const recipeItems: RecipeIngredientItem[] = dish.ingredients.map((ing, idx) => ({
    id: ing.id || `ing_${idx}`,
    ingredient_id: ing.id || `ing_${idx}`,
    quantity: Number(ing.quantity) || 0,
    mode: ing.mode === 'portions' ? 'portions' : 'g',
    ingredient: {
      id: ing.id || `ing_${idx}`,
      name: ing.name,
      protein: Number(ing.protein) || 0,
      carbs: Number(ing.carbs) || 0,
      fats: Number(ing.fats) || 0,
      calories: Number(ing.calories) || 0,
      unit: ing.unit,
      serving_size: Number(ing.serving_size) || 100,
      unit_weight_grams: ing.unit_weight_grams ? Number(ing.unit_weight_grams) : undefined,
    },
  }));

  const optimizedQuantities = optimizeRecipeMacros(recipeItems, targets);
  if (!optimizedQuantities || Object.keys(optimizedQuantities).length === 0) {
    return dish;
  }

  // Actualizar cantidades en los ingredientes del plato
  const optimizedIngredients: DishIngredient[] = dish.ingredients.map((ing, idx) => {
    const key = ing.id || `ing_${idx}`;
    const newQty = optimizedQuantities[key] !== undefined ? optimizedQuantities[key] : ing.quantity;
    return {
      ...ing,
      quantity: newQty,
    };
  });

  // Recalcular métricas totales del plato
  const totals = recalculatePlateTotals(recipeItems, optimizedQuantities);

  return {
    ...dish,
    ingredients: optimizedIngredients,
    totalProtein: totals.total_protein,
    totalCarbs: totals.total_carbs,
    totalFats: totals.total_fats,
    totalCalories: totals.total_calories,
    totalWeightGrams: totals.total_weight_grams,
  };
}

/**
 * Recalcula todos los platillos de un menú que tengan is_optimizer_active = true,
 * y recalcula los totales globales (calorías y macros) del menú.
 */
export function applyOptimizationToMenu(menu: MenuPlan): MenuPlan {
  if (!menu.dishes || menu.dishes.length === 0) {
    return menu;
  }

  let anyOptimized = false;
  const optimizedDishes = menu.dishes.map((dish) => {
    if (dish.isOptimizerActive && dish.optimizerTargets) {
      anyOptimized = true;
      return applyOptimizationToDish(dish);
    }
    return dish;
  });

  if (!anyOptimized) {
    return {
      ...menu,
      dishes: optimizedDishes,
    };
  }

  // Sumar aportes de todos los platos
  let totalKcal = 0;
  let totalP = 0;
  let totalC = 0;
  let totalF = 0;

  for (const d of optimizedDishes) {
    totalKcal += Number(d.totalCalories) || 0;
    totalP += Number(d.totalProtein) || 0;
    totalC += Number(d.totalCarbs) || 0;
    totalF += Number(d.totalFats) || 0;
  }

  // Sumar ingredientes sueltos
  for (const li of menu.looseIngredients || []) {
    const m = calculateLooseIngredientMacros(li);
    totalKcal += m.calories;
    totalP += m.protein;
    totalC += m.carbs;
    totalF += m.fat;
  }

  const roundedKcal = Math.round(totalKcal);
  const roundedP = Math.round(totalP);
  const roundedC = Math.round(totalC);
  const roundedF = Math.round(totalF);

  return {
    ...menu,
    dishes: optimizedDishes,
    kcal: roundedKcal,
    protein: roundedP,
    carbs: roundedC,
    fats: roundedF,
    macros: `${roundedP}P • ${roundedC}C • ${roundedF}G`,
  };
}
