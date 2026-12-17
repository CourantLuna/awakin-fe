import { jsPDF } from 'jspdf';
import { fetchImageAsDataUrl, loadHtmlImage } from './image-data-url.helper';
import {
  MenuPlan,
  WeeklyTemplate,
  DishItem,
  DishIngredient,
  LooseIngredientItem,
} from '../../features/intake/models/intake.models';
import { applyOptimizationToDish, applyOptimizationToMenu } from './nutrition-optimizer';

export type ShoppingCategory = 'Proteínas' | 'Carbohidratos' | 'Grasas' | 'Frutas y Verduras' | 'Otros';

export interface AggregatedShoppingItem {
  id: string;
  name: string;
  quantity: number;
  mode: 'g' | 'unidades' | 'porciones';
  unitLabel: string;
  displayQuantity: string;
  category: ShoppingCategory;
  checked: boolean;
  sourceRecipes: string[];
  unitWeightGrams?: number;
  servingSize?: number;
  rawIngredient?: any;
}

export interface ShoppingListResult {
  title: string;
  subtitle: string;
  dateGenerated: string;
  items: AggregatedShoppingItem[];
  totalUniqueItems: number;
  totalWeightGrams: number;
  categories: { name: ShoppingCategory; count: number; emoji: string }[];
  sourcesSummary: string[];
}

export interface WeeklyPlanSelectionInput {
  rowId: string;
  templateId: string | null;
  quantity: number;
}

export interface ManualMenuSelectionInput {
  menuId: string;
  selected: boolean;
  quantity: number;
}

/**
 * Normaliza cadenas para comparaciones culinarias sin tildes ni caracteres especiales
 */
export function normalizeString(str: string): string {
  return (str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

/**
 * Convierte un número decimal a fracción culinaria legible (ej. 0.5 -> "1/2", 1.25 -> "1 1/4")
 */
export function toCookingFraction(value: number): string {
  const whole = Math.floor(value);
  const decimal = value - whole;

  const fractions = [
    { val: 0, text: '' },
    { val: 0.25, text: '1/4' },
    { val: 0.333, text: '1/3' },
    { val: 0.5, text: '1/2' },
    { val: 0.666, text: '2/3' },
    { val: 0.75, text: '3/4' },
    { val: 1, text: '' },
  ];

  let closest = fractions[0];
  let minDiff = Math.abs(decimal - closest.val);

  for (let i = 1; i < fractions.length; i++) {
    const diff = Math.abs(decimal - fractions[i].val);
    if (diff < minDiff) {
      minDiff = diff;
      closest = fractions[i];
    }
  }

  let finalWhole = whole;
  if (closest.val === 1) finalWhole += 1;

  if (finalWhole === 0 && closest.text === '') return '0';
  if (finalWhole === 0) return closest.text;
  if (closest.val === 1 || closest.val === 0) return `${finalWhole}`;

  return `${finalWhole} ${closest.text}`;
}

/**
 * Clasifica un ingrediente dentro de las 5 categorías principales de compra
 */
export function classifyIngredient(name: string, sourceClassification?: string): ShoppingCategory {
  const normClass = normalizeString(sourceClassification || '');
  if (normClass.includes('proteina') || normClass.includes('protein')) return 'Proteínas';
  if (normClass.includes('carbohidrato') || normClass.includes('carb')) return 'Carbohidratos';
  if (normClass.includes('grasa') || normClass.includes('fat') || normClass.includes('lipido')) return 'Grasas';
  if (normClass.includes('vegetal') || normClass.includes('fruta') || normClass.includes('fibra')) return 'Frutas y Verduras';

  const n = normalizeString(name);

  // Proteínas
  if (
    n.includes('pollo') ||
    n.includes('carne') ||
    n.includes('pavo') ||
    n.includes('res') ||
    n.includes('cerdo') ||
    n.includes('pescado') ||
    n.includes('atun') ||
    n.includes('salmon') ||
    n.includes('sardina') ||
    n.includes('huevo') ||
    n.includes('clara') ||
    n.includes('yema') ||
    n.includes('queso') ||
    n.includes('jamon') ||
    n.includes('whey') ||
    n.includes('proteina') ||
    n.includes('yogur') ||
    n.includes('tofu')
  ) {
    return 'Proteínas';
  }

  // Carbohidratos
  if (
    n.includes('arroz') ||
    n.includes('avena') ||
    n.includes('papa') ||
    n.includes('batata') ||
    n.includes('camote') ||
    n.includes('pasta') ||
    n.includes('pan') ||
    n.includes('arepa') ||
    n.includes('quinoa') ||
    n.includes('tortilla') ||
    n.includes('platano') ||
    n.includes('yuca') ||
    n.includes('lenteja') ||
    n.includes('frijol') ||
    n.includes('garbanzo') ||
    n.includes('maiz') ||
    n.includes('granola')
  ) {
    return 'Carbohidratos';
  }

  // Grasas
  if (
    n.includes('aceite') ||
    n.includes('oliva') ||
    n.includes('aguacate') ||
    n.includes('mantequilla') ||
    n.includes('ghee') ||
    n.includes('almendra') ||
    n.includes('nuez') ||
    n.includes('mani') ||
    n.includes('cacahuate') ||
    n.includes('semilla') ||
    n.includes('chia') ||
    n.includes('linaza') ||
    n.includes('coco') ||
    n.includes('mayonesa')
  ) {
    return 'Grasas';
  }

  // Frutas y Verduras
  if (
    n.includes('tomate') ||
    n.includes('cebolla') ||
    n.includes('lechuga') ||
    n.includes('espinaca') ||
    n.includes('zanahoria') ||
    n.includes('pepino') ||
    n.includes('brocoli') ||
    n.includes('coliflor') ||
    n.includes('pimenton') ||
    n.includes('pimiento') ||
    n.includes('calabacin') ||
    n.includes('zucchini') ||
    n.includes('champinon') ||
    n.includes('seta') ||
    n.includes('manzana') ||
    n.includes('banana') ||
    n.includes('platano maduro') ||
    n.includes('fresa') ||
    n.includes('arandano') ||
    n.includes('limon') ||
    n.includes('naranja') ||
    n.includes('verde')
  ) {
    return 'Frutas y Verduras';
  }

  return 'Otros';
}

/**
 * Da formato culinario y métrico a la cantidad del producto
 */
export function formatShoppingQuantity(
  quantity: number,
  mode: 'g' | 'unidades' | 'porciones',
  unitLabel: string,
  unitWeight?: number
): string {
  const currentAmount = Math.max(0, quantity);

  if (mode === 'g') {
    const g = Math.round(currentAmount);
    if (g >= 1000) {
      const kg = (g / 1000).toFixed(2).replace(/\.00$/, '');
      const lb = (g / 453.592).toFixed(2);
      return `${kg} kg (${g}g · ${lb} lb)`;
    } else if (g >= 454) {
      const lb = (g / 453.592).toFixed(2);
      return `${g}g (${lb} lb)`;
    } else {
      return `${g}g`;
    }
  }

  if (mode === 'unidades') {
    const isWhole = Math.abs(currentAmount - Math.round(currentAmount)) < 0.05;
    const countStr = isWhole ? `${Math.round(currentAmount)}` : toCookingFraction(currentAmount);
    if (unitWeight && unitWeight > 0) {
      const totalGrams = Math.round(currentAmount * unitWeight);
      return `${countStr} ${unitLabel} (${totalGrams}g)`;
    }
    return `${countStr} ${unitLabel}`;
  }

  return `${toCookingFraction(currentAmount)} ${unitLabel || 'porción'}`;
}

export interface RawIngredientInput {
  name: string;
  quantity: number;
  mode?: string;
  unit?: string;
  unit_weight_grams?: number;
  serving_size?: number;
  sourceClassification?: string;
  rawIngredient?: any;
  sourceRecipe?: string;
}

/**
 * Motor central de Agregación y Conversión de Unidades
 */
export function aggregateIngredients(items: RawIngredientInput[]): AggregatedShoppingItem[] {
  const map = new Map<string, {
    id: string;
    name: string;
    quantity: number;
    mode: 'g' | 'unidades' | 'porciones';
    unitLabel: string;
    category: ShoppingCategory;
    unitWeightGrams?: number;
    servingSize?: number;
    sourceRecipes: Set<string>;
    rawIngredient?: any;
  }>();

  for (const item of items) {
    const rawName = String(item.name || 'Ingrediente').trim();
    if (!rawName) continue;

    const normName = normalizeString(rawName);
    const unitName = normalizeString(item.unit || '');

    // Detección de ítems de conteo discreto (huevos, piezas, rebanadas, etc.)
    const isUnitBased =
      unitName.includes('unidad') ||
      unitName.includes('pieza') ||
      unitName.includes('und') ||
      unitName.includes('ud') ||
      normName.includes('huevo') ||
      normName.includes('clara') ||
      normName.includes('yema') ||
      normName.includes('rebanada') ||
      normName.includes('tajada');

    let w = Number(item.unit_weight_grams || item.serving_size || 0);
    if (w <= 0 && isUnitBased) {
      if (normName.includes('clara')) w = 33;
      else if (normName.includes('huevo')) w = 50;
      else if (normName.includes('yema')) w = 17;
      else w = 50;
    }

    let q = Number(item.quantity) || 0;
    let modeStr: 'g' | 'unidades' | 'porciones' = 'unidades';

    const rawMode = String(item.mode || '').toLowerCase();

    if (rawMode === 'portions' || rawMode === 'porciones') {
      if (isUnitBased) {
        modeStr = 'unidades';
      } else if (w > 0) {
        q = q * w;
        modeStr = 'g';
      } else {
        modeStr = 'porciones';
      }
    } else if (rawMode === 'g' || rawMode === 'grams') {
      if (isUnitBased && w > 0) {
        q = q / w;
        modeStr = 'unidades';
      } else {
        modeStr = 'g';
      }
    } else {
      // Modo por defecto
      if (isUnitBased) {
        modeStr = 'unidades';
      } else if (w > 0) {
        modeStr = 'g';
      } else {
        modeStr = 'unidades';
      }
    }

    // Etiqueta de unidad adecuada
    let unitLabel = item.unit || 'g';
    if (modeStr === 'unidades') {
      if (normName.includes('clara')) unitLabel = q > 1 ? 'claras' : 'clara';
      else if (normName.includes('huevo')) unitLabel = q > 1 ? 'huevos' : 'huevo';
      else if (normName.includes('yema')) unitLabel = q > 1 ? 'yemas' : 'yema';
      else if (normName.includes('rebanada')) unitLabel = q > 1 ? 'rebanadas' : 'rebanada';
      else unitLabel = q > 1 ? 'unidades' : 'unidad';
    } else if (modeStr === 'g') {
      unitLabel = 'g';
    } else {
      unitLabel = q > 1 ? 'porciones' : 'porción';
    }

    const key = `${normName}::${modeStr}`;
    const category = classifyIngredient(rawName, item.sourceClassification);

    const existing = map.get(key);
    if (existing) {
      existing.quantity += q;
      if (item.sourceRecipe) existing.sourceRecipes.add(item.sourceRecipe);
    } else {
      const srcSet = new Set<string>();
      if (item.sourceRecipe) srcSet.add(item.sourceRecipe);
      map.set(key, {
        id: `shop_${map.size + 1}_${Math.random().toString(36).substring(2, 6)}`,
        name: rawName.charAt(0).toUpperCase() + rawName.slice(1),
        quantity: q,
        mode: modeStr,
        unitLabel,
        category,
        unitWeightGrams: w,
        servingSize: item.serving_size,
        sourceRecipes: srcSet,
        rawIngredient: item.rawIngredient,
      });
    }
  }

  const categoryOrder: Record<ShoppingCategory, number> = {
    Proteínas: 1,
    Carbohidratos: 2,
    Grasas: 3,
    'Frutas y Verduras': 4,
    Otros: 5,
  };

  return Array.from(map.values())
    .map((item) => ({
      id: item.id,
      key: `${item.name}::${item.mode}`,
      name: item.name,
      quantity: item.quantity,
      mode: item.mode,
      unitLabel: item.unitLabel,
      displayQuantity: formatShoppingQuantity(item.quantity, item.mode, item.unitLabel, item.unitWeightGrams),
      category: item.category,
      checked: false,
      sourceRecipes: Array.from(item.sourceRecipes),
      unitWeightGrams: item.unitWeightGrams,
      servingSize: item.servingSize,
      rawIngredient: item.rawIngredient,
    }))
    .sort((a, b) => {
      const catDiff = (categoryOrder[a.category] || 9) - (categoryOrder[b.category] || 9);
      if (catDiff !== 0) return catDiff;
      return a.name.localeCompare(b.name, 'es');
    });
}

function buildShoppingResult(
  items: AggregatedShoppingItem[],
  title: string,
  subtitle: string,
  sourcesSummary: string[]
): ShoppingListResult {
  const catMap = new Map<ShoppingCategory, number>();
  let totalGrams = 0;

  for (const it of items) {
    catMap.set(it.category, (catMap.get(it.category) || 0) + 1);
    if (it.mode === 'g') {
      totalGrams += it.quantity;
    } else if (it.mode === 'unidades' && it.unitWeightGrams) {
      totalGrams += it.quantity * it.unitWeightGrams;
    }
  }

  const categoryEmojis: Record<ShoppingCategory, string> = {
    Proteínas: '🥩',
    Carbohidratos: '🥔',
    Grasas: '🥑',
    'Frutas y Verduras': '🥦',
    Otros: '🛒',
  };

  const categories: { name: ShoppingCategory; count: number; emoji: string }[] = (
    ['Proteínas', 'Carbohidratos', 'Grasas', 'Frutas y Verduras', 'Otros'] as ShoppingCategory[]
  )
    .filter((cat) => catMap.has(cat))
    .map((cat) => ({
      name: cat,
      count: catMap.get(cat) || 0,
      emoji: categoryEmojis[cat],
    }));

  const now = new Date();
  const dateFormatted = new Intl.DateTimeFormat('es-ES', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(now);

  return {
    title,
    subtitle,
    dateGenerated: dateFormatted,
    items,
    totalUniqueItems: items.length,
    totalWeightGrams: Math.round(totalGrams),
    categories,
    sourcesSummary,
  };
}

/**
 * 1. Genera la Lista de Compras desde Plantillas Semanales (con optimizadores aplicados)
 */
export function generateShoppingListFromWeeklyPlans(
  weeklyTemplates: WeeklyTemplate[],
  selections: WeeklyPlanSelectionInput[],
  availableMenus: MenuPlan[]
): ShoppingListResult {
  const rawList: RawIngredientInput[] = [];
  const sources: string[] = [];

  const menuMap = new Map<string, MenuPlan>();
  for (const m of availableMenus) {
    menuMap.set(m.id, applyOptimizationToMenu(m));
  }

  for (const sel of selections) {
    if (!sel.templateId || sel.quantity <= 0) continue;
    const template = weeklyTemplates.find((t) => t.id === sel.templateId);
    if (!template) continue;

    const weeks = Math.max(1, sel.quantity);
    sources.push(`${template.name} (${weeks} ${weeks === 1 ? 'semana' : 'semanas'})`);

    for (const assignment of template.assignments || []) {
      if (!assignment.menuId) continue;
      const menu = menuMap.get(assignment.menuId);
      if (!menu) continue;

      // Extraer platos del menú (ya optimizados)
      for (const dish of menu.dishes || []) {
        const activeDish = dish.isOptimizerActive && dish.optimizerTargets ? applyOptimizationToDish(dish) : dish;
        for (const ing of activeDish.ingredients || []) {
          rawList.push({
            name: ing.name,
            quantity: (Number(ing.quantity) || 0) * weeks,
            mode: ing.mode,
            unit: ing.unit,
            unit_weight_grams: ing.unit_weight_grams,
            serving_size: ing.serving_size,
            sourceClassification: ing.sourceClassification,
            rawIngredient: ing.rawIngredientObj,
            sourceRecipe: activeDish.name,
          });
        }
      }

      // Extraer ingredientes sueltos del menú
      for (const li of menu.looseIngredients || []) {
        rawList.push({
          name: li.name,
          quantity: (Number(li.quantity) || 0) * weeks,
          mode: li.mode,
          unit: li.unit,
          sourceClassification: li.sourceClassification,
          sourceRecipe: `Menú ${menu.name}`,
        });
      }
    }
  }

  const items = aggregateIngredients(rawList);
  return buildShoppingResult(
    items,
    'Lista de Compras Semanal',
    sources.join(' · ') || 'Planes Semanales Seleccionados',
    sources
  );
}

/**
 * 2. Genera la Lista de Compras desde Selección Manual de Menús (con optimizadores aplicados)
 */
export function generateShoppingListFromMenus(
  selections: ManualMenuSelectionInput[],
  availableMenus: MenuPlan[]
): ShoppingListResult {
  const rawList: RawIngredientInput[] = [];
  const sources: string[] = [];

  const menuMap = new Map<string, MenuPlan>();
  for (const m of availableMenus) {
    menuMap.set(m.id, applyOptimizationToMenu(m));
  }

  for (const sel of selections) {
    if (!sel.selected || sel.quantity <= 0) continue;
    const menu = menuMap.get(sel.menuId);
    if (!menu) continue;

    const days = Math.max(1, sel.quantity);
    sources.push(`${menu.name} (${days} ${days === 1 ? 'día' : 'días'})`);

    for (const dish of menu.dishes || []) {
      const activeDish = dish.isOptimizerActive && dish.optimizerTargets ? applyOptimizationToDish(dish) : dish;
      for (const ing of activeDish.ingredients || []) {
        rawList.push({
          name: ing.name,
          quantity: (Number(ing.quantity) || 0) * days,
          mode: ing.mode,
          unit: ing.unit,
          unit_weight_grams: ing.unit_weight_grams,
          serving_size: ing.serving_size,
          sourceClassification: ing.sourceClassification,
          rawIngredient: ing.rawIngredientObj,
          sourceRecipe: activeDish.name,
        });
      }
    }

    for (const li of menu.looseIngredients || []) {
      rawList.push({
        name: li.name,
        quantity: (Number(li.quantity) || 0) * days,
        mode: li.mode,
        unit: li.unit,
        sourceClassification: li.sourceClassification,
        sourceRecipe: `Menú ${menu.name}`,
      });
    }
  }

  const items = aggregateIngredients(rawList);
  return buildShoppingResult(
    items,
    'Lista de Compras por Menú',
    sources.join(' · ') || 'Selección Manual de Menús',
    sources
  );
}

/**
 * 3. Genera la Lista de Compras desde una Receta/Plato individual
 */
export function generateShoppingListFromDish(dish: DishItem, portions: number = 1): ShoppingListResult {
  const activeDish = dish.isOptimizerActive && dish.optimizerTargets ? applyOptimizationToDish(dish) : dish;
  const p = Math.max(1, portions);

  const rawList: RawIngredientInput[] = (activeDish.ingredients || []).map((ing) => ({
    name: ing.name,
    quantity: (Number(ing.quantity) || 0) * p,
    mode: ing.mode,
    unit: ing.unit,
    unit_weight_grams: ing.unit_weight_grams,
    serving_size: ing.serving_size,
    sourceClassification: ing.sourceClassification,
    rawIngredient: ing.rawIngredientObj,
    sourceRecipe: activeDish.name,
  }));

  const items = aggregateIngredients(rawList);
  return buildShoppingResult(
    items,
    `Lista de Compras: ${activeDish.name}`,
    `${p} ${p === 1 ? 'porción calculada' : 'porciones calculadas'}${activeDish.isOptimizerActive ? ' (Optimizado)' : ''}`,
    [activeDish.name]
  );
}

/**
 * Genera el texto formateado con casillas [ ] para copiar al portapapeles (WhatsApp / Notas)
 */
export function formatShoppingListAsText(result: ShoppingListResult): string {
  const lines: string[] = [];
  lines.push(`🛒 *${result.title.toUpperCase()}*`);
  lines.push(`📅 ${result.dateGenerated} · ${result.totalUniqueItems} productos`);
  if (result.subtitle) {
    lines.push(`📋 _${result.subtitle}_`);
  }
  lines.push('');

  const categoryEmojis: Record<ShoppingCategory, string> = {
    Proteínas: '🥩',
    Carbohidratos: '🥔',
    Grasas: '🥑',
    'Frutas y Verduras': '🥦',
    Otros: '🛒',
  };

  const grouped = new Map<ShoppingCategory, AggregatedShoppingItem[]>();
  for (const it of result.items) {
    if (!grouped.has(it.category)) grouped.set(it.category, []);
    grouped.get(it.category)!.push(it);
  }

  for (const cat of ['Proteínas', 'Carbohidratos', 'Grasas', 'Frutas y Verduras', 'Otros'] as ShoppingCategory[]) {
    const list = grouped.get(cat);
    if (!list || list.length === 0) continue;

    lines.push(`${categoryEmojis[cat]} *${cat.toUpperCase()}*`);
    for (const it of list) {
      const checkMark = it.checked ? '[x]' : '[ ]';
      lines.push(`${checkMark} ${it.name}: ${it.displayQuantity}`);
    }
    lines.push('');
  }

  lines.push('⚡ _Generado con Awakin Protocol_');
  return lines.join('\n');
}

export interface ShoppingListPdfBranding {
  kinName?: string | null;
  kinLogoUrl?: string | null;
  intakeIconUrl?: string | null;
  mealsBannerUrl?: string | null;
  primaryColor?: string | null;
  secondaryColor?: string | null;
  coachNames?: string[];
  athleteName?: string | null;
}

type PdfRgb = [number, number, number];

function parseHexRgb(hex: string | null | undefined, fallback: PdfRgb): PdfRgb {
  if (!hex) return fallback;
  const clean = hex.trim().replace('#', '');
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean;
  if (!/^[0-9a-fA-F]{6}$/.test(full)) return fallback;
  return [
    parseInt(full.slice(0, 2), 16),
    parseInt(full.slice(2, 4), 16),
    parseInt(full.slice(4, 6), 16),
  ];
}

function mixRgbWithWhite(rgb: PdfRgb, ratio: number): PdfRgb {
  return [
    Math.round(rgb[0] + (255 - rgb[0]) * ratio),
    Math.round(rgb[1] + (255 - rgb[1]) * ratio),
    Math.round(rgb[2] + (255 - rgb[2]) * ratio),
  ];
}

function darkenRgb(rgb: PdfRgb, ratio: number): PdfRgb {
  return [
    Math.round(rgb[0] * (1 - ratio)),
    Math.round(rgb[1] * (1 - ratio)),
    Math.round(rgb[2] * (1 - ratio)),
  ];
}

async function loadPdfLogoPng(url?: string | null): Promise<{ dataUrl: string; aspectRatio: number } | null> {
  if (!url) return null;
  try {
    let source = url;
    if (/^https?:\/\//i.test(url)) {
      const converted = await fetchImageAsDataUrl(url);
      if (!converted) return null;
      source = converted;
    }
    const img = await loadHtmlImage(source, 5000);
    if (!img) return null;
    const w = img.naturalWidth || img.width || 128;
    const h = img.naturalHeight || img.height || 128;
    const maxDim = 256;
    const scale = Math.min(1, maxDim / Math.max(w, h));
    const cw = Math.max(1, Math.round(w * scale));
    const ch = Math.max(1, Math.round(h * scale));
    const canvas = document.createElement('canvas');
    canvas.width = cw;
    canvas.height = ch;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0, cw, ch);
    return { dataUrl: canvas.toDataURL('image/png'), aspectRatio: cw / ch };
  } catch {
    return null;
  }
}

/**
 * Renderiza el fondo del header banner con la imagen "Comidas" del Kin (object-cover)
 * + capa oscura/gradiente translúcida para garantizar alto contraste del texto overlay.
 */
async function buildBannerBackgroundDataUrl(
  bannerUrl: string | null | undefined,
  primary: PdfRgb,
  secondary: PdfRgb
): Promise<string | null> {
  if (typeof document === 'undefined') return null;
  try {
    const W = 1200;
    const H = 310;
    const R = 28;
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    // Recorte con esquinas redondeadas
    ctx.beginPath();
    ctx.moveTo(R, 0);
    ctx.lineTo(W - R, 0);
    ctx.quadraticCurveTo(W, 0, W, R);
    ctx.lineTo(W, H - R);
    ctx.quadraticCurveTo(W, H, W - R, H);
    ctx.lineTo(R, H);
    ctx.quadraticCurveTo(0, H, 0, H - R);
    ctx.lineTo(0, R);
    ctx.quadraticCurveTo(0, 0, R, 0);
    ctx.closePath();
    ctx.clip();

    // Base oscura teñida con el color primario del Kin
    const darkP = darkenRgb(primary, 0.72);
    const darkS = darkenRgb(secondary, 0.78);
    const baseGrad = ctx.createLinearGradient(0, 0, W, H);
    baseGrad.addColorStop(0, `rgb(${darkP[0]}, ${darkP[1]}, ${darkP[2]})`);
    baseGrad.addColorStop(1, `rgb(${darkS[0]}, ${darkS[1]}, ${darkS[2]})`);
    ctx.fillStyle = baseGrad;
    ctx.fillRect(0, 0, W, H);

    // Imagen de fondo "Comidas" del Kin (si existe) con object-cover
    if (bannerUrl) {
      let src = bannerUrl;
      if (/^https?:\/\//i.test(bannerUrl)) {
        const converted = await fetchImageAsDataUrl(bannerUrl);
        if (converted) src = converted;
      }
      const img = await loadHtmlImage(src, 6000);
      if (img && (img.naturalWidth || img.width) > 0) {
        const iw = img.naturalWidth || img.width;
        const ih = img.naturalHeight || img.height;
        const scale = Math.max(W / iw, H / ih);
        const dw = iw * scale;
        const dh = ih * scale;
        const dx = (W - dw) / 2;
        const dy = (H - dh) / 2;
        ctx.drawImage(img, dx, dy, dw, dh);

        // Scrim oscuro translúcido + tinte sutil del Kin para máximo contraste del texto overlay
        const overlayGrad = ctx.createLinearGradient(0, 0, W, H);
        overlayGrad.addColorStop(0, `rgba(${Math.round(darkP[0] * 0.4)}, ${Math.round(darkP[1] * 0.4)}, ${Math.round(darkP[2] * 0.4)}, 0.80)`);
        overlayGrad.addColorStop(0.55, 'rgba(12, 10, 9, 0.68)');
        overlayGrad.addColorStop(1, `rgba(${Math.round(darkS[0] * 0.45)}, ${Math.round(darkS[1] * 0.45)}, ${Math.round(darkS[2] * 0.45)}, 0.82)`);
        ctx.fillStyle = overlayGrad;
        ctx.fillRect(0, 0, W, H);
      }
    }

    // Franja inferior decorativa con colores primario y secundario del Kin
    const barH = 10;
    const barGrad = ctx.createLinearGradient(0, H - barH, W, H - barH);
    barGrad.addColorStop(0, `rgb(${primary[0]}, ${primary[1]}, ${primary[2]})`);
    barGrad.addColorStop(1, `rgb(${secondary[0]}, ${secondary[1]}, ${secondary[2]})`);
    ctx.fillStyle = barGrad;
    ctx.fillRect(0, H - barH, W, barH);

    return canvas.toDataURL('image/png');
  } catch {
    return null;
  }
}

/**
 * Genera un PDF A4 limpio, profesional y con branding del Kin (banner Comidas + overlay, logos, colores y coaches)
 */
export async function generateShoppingListPdf(
  result: ShoppingListResult,
  branding?: ShoppingListPdfBranding | null
): Promise<jsPDF> {
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  const pageWidth = 210;
  const pageHeight = 297;
  const margin = 14;
  const usableWidth = pageWidth - margin * 2;

  const primaryRgb = parseHexRgb(branding?.primaryColor, [245, 158, 11]); // #F59E0B fallback
  const secondaryRgb = parseHexRgb(branding?.secondaryColor, [16, 185, 129]); // #10B981 fallback
  const softPrimaryTint = mixRgbWithWhite(primaryRgb, 0.88);
  const darkPrimary = darkenRgb(primaryRgb, 0.25);

  const kinName = (branding?.kinName || '').trim();
  const displayBrand = kinName ? kinName.toUpperCase() : 'AWAKIN PROTOCOL';
  const coachList = (branding?.coachNames || []).map((n) => String(n || '').trim()).filter(Boolean);
  const coachLabel =
    coachList.length > 1
      ? `Coaches: ${coachList.join(' · ')}`
      : coachList.length === 1
        ? `Coach: ${coachList[0]}`
        : '';

  // Cargar en paralelo banner de "Comidas" + logo del Kin + icono Intake Active
  const [bannerBgDataUrl, kinLogoImg, intakeIconImg] = await Promise.all([
    buildBannerBackgroundDataUrl(branding?.mealsBannerUrl, primaryRgb, secondaryRgb),
    loadPdfLogoPng(branding?.kinLogoUrl),
    loadPdfLogoPng(branding?.intakeIconUrl || '/icons/intake-active.png'),
  ]);

  let y = margin;

  function drawHeader(isFirstPage: boolean) {
    if (isFirstPage) {
      const bannerH = 44;

      if (bannerBgDataUrl) {
        doc.addImage(bannerBgDataUrl, 'PNG', margin, y, usableWidth, bannerH);
      } else {
        const darkP = darkenRgb(primaryRgb, 0.65);
        doc.setFillColor(darkP[0], darkP[1], darkP[2]);
        doc.roundedRect(margin, y, usableWidth, bannerH, 4, 4, 'F');
        doc.setFillColor(primaryRgb[0], primaryRgb[1], primaryRgb[2]);
        doc.rect(margin, y + bannerH - 1.8, usableWidth, 1.8, 'F');
      }

      const padX = 5.5;
      let cursorX = margin + padX;
      const topRowY = y + 5;

      // Logo del Kin (sin fondo, transparente directo sobre el banner)
      if (kinLogoImg) {
        const logoBox = 12;
        const fitW = kinLogoImg.aspectRatio >= 1 ? logoBox : logoBox * kinLogoImg.aspectRatio;
        const fitH = kinLogoImg.aspectRatio >= 1 ? logoBox / kinLogoImg.aspectRatio : logoBox;
        doc.addImage(
          kinLogoImg.dataUrl,
          'PNG',
          cursorX + (logoBox - fitW) / 2,
          topRowY + (logoBox - fitH) / 2,
          fitW,
          fitH
        );
        cursorX += logoBox + 2.8;
      }

      // Icono Intake Active (del Kin o AWAKIN, sin fondo)
      if (intakeIconImg) {
        const iconBox = 10;
        const iconY = topRowY + 1;
        const fitW = intakeIconImg.aspectRatio >= 1 ? iconBox : iconBox * intakeIconImg.aspectRatio;
        const fitH = intakeIconImg.aspectRatio >= 1 ? iconBox / intakeIconImg.aspectRatio : iconBox;
        doc.addImage(
          intakeIconImg.dataUrl,
          'PNG',
          cursorX + (iconBox - fitW) / 2,
          iconY + (iconBox - fitH) / 2,
          fitW,
          fitH
        );
        cursorX += iconBox + 3.2;
      }

      // Nombre del Kin + subtítulo módulo
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(12.5);
      doc.setTextColor(255, 255, 255);
      doc.text(displayBrand, cursorX, topRowY + 5);

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.5);
      const lightSec = mixRgbWithWhite(secondaryRgb, 0.55);
      doc.setTextColor(lightSec[0], lightSec[1], lightSec[2]);
      const subtitleTag = kinName ? 'AWAKIN INTAKE · LISTA DE COMPRAS' : 'LISTA DE COMPRAS INTELIGENTE';
      doc.text(subtitleTag, cursorX, topRowY + 9.8);

      // Fecha + total productos a la derecha
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.5);
      doc.setTextColor(255, 255, 255);
      doc.text(result.dateGenerated, margin + usableWidth - padX, topRowY + 4.5, { align: 'right' });

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.5);
      doc.setTextColor(229, 231, 235);
      doc.text(
        `${result.totalUniqueItems} ${result.totalUniqueItems === 1 ? 'producto' : 'productos'}`,
        margin + usableWidth - padX,
        topRowY + 9.2,
        { align: 'right' }
      );

      // Título principal de la lista de compras (overlay inferior)
      const titleY = y + 23.5;
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(11);
      doc.setTextColor(255, 255, 255);
      const splitTitle = doc.splitTextToSize(result.title.toUpperCase(), usableWidth - padX * 2).slice(0, 2);
      doc.text(splitTitle, margin + padX, titleY);

      // Pie del banner: Origen a la izquierda y Coach(es) a la derecha
      const metaY = y + bannerH - 5.2;
      if (result.subtitle) {
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(7.8);
        doc.setTextColor(229, 231, 235);
        const maxOriginW = coachLabel ? usableWidth * 0.52 : usableWidth - padX * 2;
        const originLine = doc.splitTextToSize(`Origen: ${result.subtitle}`, maxOriginW)[0] || '';
        doc.text(originLine, margin + padX, metaY);
      }

      if (coachLabel) {
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(7.8);
        const lightPrim = mixRgbWithWhite(primaryRgb, 0.65);
        doc.setTextColor(lightPrim[0], lightPrim[1], lightPrim[2]);
        const maxCoachW = usableWidth * 0.44;
        const coachLine = doc.splitTextToSize(coachLabel, maxCoachW)[0] || '';
        doc.text(coachLine, margin + usableWidth - padX, metaY, { align: 'right' });
      }

      y += bannerH + 6.5;
      return;
    }

    // Encabezado compacto en páginas de continuación
    doc.setFillColor(primaryRgb[0], primaryRgb[1], primaryRgb[2]);
    doc.rect(margin, y, usableWidth * 0.72, 2, 'F');
    doc.setFillColor(secondaryRgb[0], secondaryRgb[1], secondaryRgb[2]);
    doc.rect(margin + usableWidth * 0.72, y, usableWidth * 0.28, 2, 'F');
    y += 6.5;

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.setTextColor(28, 25, 23);
    doc.text(displayBrand, margin, y);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(120, 113, 108);
    doc.text(result.dateGenerated, pageWidth - margin, y, { align: 'right' });
    y += 5;

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(darkPrimary[0], darkPrimary[1], darkPrimary[2]);
    const contTitle = doc.splitTextToSize(`${result.title.toUpperCase()} (CONTINUACIÓN)`, usableWidth)[0] || '';
    doc.text(contTitle, margin, y);
    y += 4;

    doc.setDrawColor(229, 231, 235);
    doc.setLineWidth(0.35);
    doc.line(margin, y, pageWidth - margin, y);
    y += 5.5;
  }

  drawHeader(true);

  // Agrupar ítems por categoría
  const grouped = new Map<ShoppingCategory, AggregatedShoppingItem[]>();
  for (const it of result.items) {
    if (!grouped.has(it.category)) grouped.set(it.category, []);
    grouped.get(it.category)!.push(it);
  }

  const cats: ShoppingCategory[] = [
    'Proteínas',
    'Carbohidratos',
    'Grasas',
    'Frutas y Verduras',
    'Otros',
  ];

  // Ancho completo disponible para los nombres de ingredientes sin truncar
  const maxTextWidth = usableWidth - 10 - 28;

  for (const cat of cats) {
    const list = grouped.get(cat);
    if (!list || list.length === 0) continue;

    // Verificar si cabe el encabezado de categoría + al menos 1 ítem
    if (y + 16 > pageHeight - 16) {
      doc.addPage();
      y = margin;
      drawHeader(false);
    }

    // Título de categoría con fondo teñido del color primario del Kin + acento lateral
    doc.setFillColor(softPrimaryTint[0], softPrimaryTint[1], softPrimaryTint[2]);
    doc.roundedRect(margin, y - 4, usableWidth, 6.4, 1.4, 1.4, 'F');
    doc.setFillColor(primaryRgb[0], primaryRgb[1], primaryRgb[2]);
    doc.roundedRect(margin, y - 4, 2.2, 6.4, 0.8, 0.8, 'F');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(darkPrimary[0], darkPrimary[1], darkPrimary[2]);
    doc.text(`${cat.toUpperCase()} (${list.length})`, margin + 4.5, y);
    y += 5.8;

    // Ítems de la categoría a ancho completo
    for (const it of list) {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.5);
      const nameLines = doc.splitTextToSize(it.name, maxTextWidth);
      const rowHeight = Math.max(5.8, nameLines.length * 4.2 + 1.5);

      if (y + rowHeight > pageHeight - 14) {
        doc.addPage();
        y = margin;
        drawHeader(false);
      }

      // Casilla de verificación cuadrada [ ] con borde sutil del Kin
      const checkBorder = it.checked ? primaryRgb : ([156, 163, 175] as PdfRgb);
      doc.setDrawColor(checkBorder[0], checkBorder[1], checkBorder[2]);
      doc.setLineWidth(0.38);
      doc.rect(margin + 1.5, y - 2.8, 3.4, 3.4);

      if (it.checked) {
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(7.5);
        doc.setTextColor(primaryRgb[0], primaryRgb[1], primaryRgb[2]);
        doc.text('✓', margin + 2.2, y);
      }

      // Nombre del producto sin truncar
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.5);
      doc.setTextColor(17, 24, 39);
      doc.text(nameLines, margin + 7.5, y);

      // Cantidad a la derecha alineada en el extremo de la tabla
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8);
      doc.setTextColor(75, 85, 99);
      doc.text(it.displayQuantity, margin + usableWidth - 2, y, { align: 'right' });

      // Línea divisoria muy sutil entre filas
      doc.setDrawColor(243, 244, 246);
      doc.setLineWidth(0.2);
      doc.line(margin + 7.5, y + rowHeight - 2.5, margin + usableWidth, y + rowHeight - 2.5);

      y += rowHeight;
    }

    y += 3.5;
  }

  // Numeración de páginas y branding en el pie
  const pageCount = doc.getNumberOfPages();
  const footerParts = [kinName || 'Awakin Protocol'];
  if (coachLabel) footerParts.push(coachLabel);
  footerParts.push('Awakin Intake');
  const footerBrand = footerParts.join(' · ');

  for (let i = 1; i <= pageCount; i++) {
    doc.setPage(i);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.3);
    doc.setTextColor(156, 163, 175);
    doc.text(
      `Página ${i} de ${pageCount} · ${footerBrand}`,
      pageWidth / 2,
      pageHeight - 7,
      { align: 'center' }
    );
  }

  return doc;
}

