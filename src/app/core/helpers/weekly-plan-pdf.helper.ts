import { jsPDF } from 'jspdf';
import { environment } from '../../../environments/environment';
import {
  DishItem,
  MenuPlan,
  WeeklyTemplate,
} from '../../features/intake/models/intake.models';
import {
  calculateDishMacrosFromIngredients,
  calculateLooseIngredientMacros,
  formatQuantity,
} from './nutrition-optimizer';

export interface KinPdfBranding {
  kinName?: string | null;
  kinLogoUrl?: string | null;
  primaryColor?: string | null;
  secondaryColor?: string | null;
}

const MEAL_ORDER = [
  'BREAKFAST',
  'SNACK_AM',
  'LUNCH',
  'SNACK_PM',
  'DINNER',
  'SNACK_EXTRA',
  'DRINK',
] as const;

const MEAL_LABELS: Record<string, string> = {
  BREAKFAST: 'DESAYUNO',
  SNACK_AM: 'MERIENDA AM',
  LUNCH: 'ALMUERZO',
  SNACK_PM: 'MERIENDA PM',
  DINNER: 'CENA',
  SNACK_EXTRA: 'MERIENDA EXTRA',
  DRINK: 'BEBIDAS',
};

const MEAL_COLORS: Record<string, [number, number, number]> = {
  BREAKFAST: [245, 158, 11],
  SNACK_AM: [16, 185, 129],
  LUNCH: [5, 150, 105],
  SNACK_PM: [249, 115, 22],
  DINNER: [79, 70, 229],
  SNACK_EXTRA: [139, 92, 246],
  DRINK: [14, 165, 233],
};

const DAY_LABELS = [
  'Lunes',
  'Martes',
  'Miércoles',
  'Jueves',
  'Viernes',
  'Sábado',
  'Domingo',
];

type Rgb = [number, number, number];

interface LoadedLogo {
  dataUrl: string;
  aspectRatio: number; // width / height
}

interface MealCardData {
  mealType: string;
  mealLabel: string;
  title: string;
  coverImageUrls: string[];
  protein: number;
  carbs: number;
  fats: number;
  calories: number;
  weightGrams: number;
  satietyIndex: number;
  ingredients: { name: string; qtyText: string }[];
}

interface DayMenuSummary {
  dayIndex: number;
  dayLabel: string;
  menu: MenuPlan | null;
  cards: MealCardData[];
  totalKcal: number;
  totalP: number;
  totalC: number;
  totalF: number;
}

function hexToRgb(hex?: string | null, fallback: Rgb = [254, 151, 10]): Rgb {
  if (!hex) return fallback;
  const clean = hex.trim().replace('#', '');
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return fallback;
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

function mixWithWhite(rgb: Rgb, whiteWeight: number): Rgb {
  const w = Math.max(0, Math.min(1, whiteWeight));
  return [
    Math.round(rgb[0] * (1 - w) + 255 * w),
    Math.round(rgb[1] * (1 - w) + 255 * w),
    Math.round(rgb[2] * (1 - w) + 255 * w),
  ];
}

function resolveMenu(
  menuId: string | null | undefined,
  menuObj: MenuPlan | null | undefined,
  availableMenus: MenuPlan[],
): MenuPlan | null {
  if (menuObj) return menuObj;
  if (!menuId) return null;
  return availableMenus.find((m) => String(m.id) === String(menuId)) || null;
}

function getDishMacros(dish: DishItem) {
  let kcal = Math.round(Number(dish.totalCalories || 0));
  let p = Math.round(Number(dish.totalProtein || 0));
  let c = Math.round(Number(dish.totalCarbs || 0));
  let f = Math.round(Number(dish.totalFats || 0));
  if (kcal === 0 && p === 0 && c === 0 && f === 0 && dish.ingredients?.length) {
    const calc = calculateDishMacrosFromIngredients(dish.ingredients);
    kcal = Math.round(calc.calories);
    p = Math.round(calc.protein);
    c = Math.round(calc.carbs);
    f = Math.round(calc.fat);
  }
  return { kcal, p, c, f };
}

function buildMealCards(menu: MenuPlan): MealCardData[] {
  const cards: MealCardData[] = [];

  for (const mType of MEAL_ORDER) {
    const dishes = (menu.dishes || []).filter((d) => d.mealType === mType);
    const loose = (menu.looseIngredients || []).filter((li) => li.mealType === mType);

    if (dishes.length === 0 && loose.length === 0) continue;

    let totalKcal = 0;
    let totalP = 0;
    let totalC = 0;
    let totalF = 0;
    let totalWeight = 0;
    let maxSatiety = 0;
    const ingRows: { name: string; qtyText: string }[] = [];
    const coverUrls: string[] = [];

    for (const dish of dishes) {
      const m = getDishMacros(dish);
      totalKcal += m.kcal;
      totalP += m.p;
      totalC += m.c;
      totalF += m.f;
      totalWeight += Math.round(Number(dish.totalWeightGrams || 0));
      maxSatiety = Math.max(maxSatiety, Number(dish.satietyIndex || 0));
      if (dish.coverImageUrl && !coverUrls.includes(dish.coverImageUrl)) {
        coverUrls.push(dish.coverImageUrl);
      }
      for (const ing of dish.ingredients || []) {
        if (!dish.coverImageUrl) {
          const dIngUrl =
            (ing as any).coverImageUrl ||
            (ing as any).photo_urls?.[0] ||
            (ing as any).image_url ||
            (ing as any).photo_url ||
            null;
          if (dIngUrl && !coverUrls.includes(dIngUrl)) {
            coverUrls.push(dIngUrl);
          }
        }
        ingRows.push({
          name: ing.name,
          qtyText: formatQuantity(ing.quantity, ing.unit, ing.mode),
        });
      }
    }

    for (const li of loose) {
      const m = calculateLooseIngredientMacros(li);
      totalKcal += m.calories;
      totalP += m.protein;
      totalC += m.carbs;
      totalF += m.fat;
      const liUrl =
        (li as any).coverImageUrl ||
        (li as any).photo_urls?.[0] ||
        (li as any).image_url ||
        (li as any).photo_url ||
        null;
      if (liUrl && !coverUrls.includes(liUrl)) {
        coverUrls.push(liUrl);
      }
      ingRows.push({
        name: li.name,
        qtyText: formatQuantity(li.quantity, li.unit, li.mode),
      });
    }

    const title =
      dishes.length > 0
        ? dishes.map((d) => d.name || 'Platillo').join(' + ')
        : `Ingredientes - ${MEAL_LABELS[mType] || mType}`;

    cards.push({
      mealType: mType,
      mealLabel: MEAL_LABELS[mType] || mType,
      title,
      coverImageUrls: coverUrls,
      protein: Math.round(totalP),
      carbs: Math.round(totalC),
      fats: Math.round(totalF),
      calories: Math.round(totalKcal),
      weightGrams: totalWeight,
      satietyIndex: maxSatiety,
      ingredients: ingRows,
    });
  }

  return cards;
}

function buildDaySummaries(
  plan: WeeklyTemplate,
  availableMenus: MenuPlan[],
): DayMenuSummary[] {
  return [0, 1, 2, 3, 4, 5, 6].map((idx) => {
    const asg = plan.assignments?.[idx];
    const menu = resolveMenu(asg?.menuId, asg?.menu, availableMenus);
    const cards = menu ? buildMealCards(menu) : [];
    const totalKcal = cards.reduce((s, c) => s + c.calories, 0);
    const totalP = cards.reduce((s, c) => s + c.protein, 0);
    const totalC = cards.reduce((s, c) => s + c.carbs, 0);
    const totalF = cards.reduce((s, c) => s + c.fats, 0);

    return {
      dayIndex: idx,
      dayLabel: DAY_LABELS[idx],
      menu,
      cards,
      totalKcal,
      totalP,
      totalC,
      totalF,
    };
  });
}

function computeMenuSignature(cards: MealCardData[]): string {
  return cards
    .map(
      (c) =>
        `${c.mealType}|${c.title}|${c.ingredients
          .map((i) => `${i.name}:${i.qtyText}`)
          .join(',')}`,
    )
    .join('||');
}

function loadHtmlImageDirect(src: string, timeoutMs = 4500): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    if (typeof Image === 'undefined') {
      resolve(null);
      return;
    }
    const img = new Image();
    img.crossOrigin = 'anonymous';
    const timer = window.setTimeout(() => resolve(null), timeoutMs);
    img.onload = () => {
      window.clearTimeout(timer);
      resolve(img);
    };
    img.onerror = () => {
      window.clearTimeout(timer);
      resolve(null);
    };
    img.src = src;
  });
}

async function loadHtmlImage(src: string, timeoutMs = 4500): Promise<HTMLImageElement | null> {
  if (!src) return null;
  const direct = await loadHtmlImageDirect(src, timeoutMs);
  if (direct) return direct;
  if (/^https?:\/\//i.test(src) && !src.includes('/system/image-proxy')) {
    const proxyBase = environment?.apiUrl || 'https://api.awakin.app/api/v1';
    const proxied = `${proxyBase}/system/image-proxy?url=${encodeURIComponent(src)}`;
    return loadHtmlImageDirect(proxied, 7000);
  }
  return null;
}

/**
 * Renderiza una imagen con object-fit: cover (sin distorsión) y esquinas redondeadas transparentes en PNG.
 */
async function renderCoverImagePng(
  url: string,
  widthPx = 640,
  heightPx = 380,
  radiusPx = 28,
): Promise<string | null> {
  const img = await loadHtmlImage(url);
  if (!img || !img.naturalWidth || !img.naturalHeight || typeof document === 'undefined') {
    return null;
  }

  try {
    const canvas = document.createElement('canvas');
    canvas.width = widthPx;
    canvas.height = heightPx;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    ctx.clearRect(0, 0, widthPx, heightPx);
    ctx.beginPath();
    ctx.moveTo(radiusPx, 0);
    ctx.lineTo(widthPx - radiusPx, 0);
    ctx.quadraticCurveTo(widthPx, 0, widthPx, radiusPx);
    ctx.lineTo(widthPx, heightPx - radiusPx);
    ctx.quadraticCurveTo(widthPx, heightPx, widthPx - radiusPx, heightPx);
    ctx.lineTo(radiusPx, heightPx);
    ctx.quadraticCurveTo(0, heightPx, 0, heightPx - radiusPx);
    ctx.lineTo(0, radiusPx);
    ctx.quadraticCurveTo(0, 0, radiusPx, 0);
    ctx.closePath();
    ctx.clip();

    const imgRatio = img.naturalWidth / img.naturalHeight;
    const targetRatio = widthPx / heightPx;
    let drawW = widthPx;
    let drawH = heightPx;
    let offsetX = 0;
    let offsetY = 0;

    if (imgRatio > targetRatio) {
      drawH = heightPx;
      drawW = heightPx * imgRatio;
      offsetX = (widthPx - drawW) / 2;
    } else {
      drawW = widthPx;
      drawH = widthPx / imgRatio;
      offsetY = (heightPx - drawH) / 2;
    }

    ctx.drawImage(img, offsetX, offsetY, drawW, drawH);

    // Sutil viñeta superior para legibilidad del badge
    const grad = ctx.createLinearGradient(0, 0, 0, heightPx * 0.45);
    grad.addColorStop(0, 'rgba(15, 23, 42, 0.28)');
    grad.addColorStop(1, 'rgba(15, 23, 42, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, widthPx, heightPx * 0.45);

    return canvas.toDataURL('image/png');
  } catch {
    return null;
  }
}

function drawCoverToCtx(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  dx: number,
  dy: number,
  dw: number,
  dh: number,
): void {
  const imgRatio = img.naturalWidth / img.naturalHeight;
  const targetRatio = dw / dh;
  let sx = 0;
  let sy = 0;
  let sw = img.naturalWidth;
  let sh = img.naturalHeight;

  if (imgRatio > targetRatio) {
    sw = img.naturalHeight * targetRatio;
    sx = (img.naturalWidth - sw) / 2;
  } else {
    sh = img.naturalWidth / targetRatio;
    sy = (img.naturalHeight - sh) / 2;
  }
  ctx.drawImage(img, sx, sy, sw, sh, dx, dy, dw, dh);
}

/**
 * Renderiza el fondo completo de una celda de la tabla con 1 o más fotos en collage (object-fit: cover)
 * más un overlay oscuro para garantizar legibilidad del texto blanco encima.
 */
function renderCellCollageBgPng(
  images: HTMLImageElement[],
  widthPx = 360,
  heightPx = 260,
): string | null {
  if (!images || images.length === 0 || typeof document === 'undefined') return null;
  try {
    const canvas = document.createElement('canvas');
    canvas.width = widthPx;
    canvas.height = heightPx;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    const list = images.slice(0, 4);
    if (list.length === 1) {
      drawCoverToCtx(ctx, list[0], 0, 0, widthPx, heightPx);
    } else if (list.length === 2) {
      const halfW = widthPx / 2;
      drawCoverToCtx(ctx, list[0], 0, 0, halfW, heightPx);
      drawCoverToCtx(ctx, list[1], halfW, 0, halfW, heightPx);
    } else if (list.length === 3) {
      const halfW = widthPx / 2;
      const halfH = heightPx / 2;
      drawCoverToCtx(ctx, list[0], 0, 0, halfW, heightPx);
      drawCoverToCtx(ctx, list[1], halfW, 0, halfW, halfH);
      drawCoverToCtx(ctx, list[2], halfW, halfH, halfW, halfH);
    } else {
      const halfW = widthPx / 2;
      const halfH = heightPx / 2;
      drawCoverToCtx(ctx, list[0], 0, 0, halfW, halfH);
      drawCoverToCtx(ctx, list[1], halfW, 0, halfW, halfH);
      drawCoverToCtx(ctx, list[2], 0, halfH, halfW, halfH);
      drawCoverToCtx(ctx, list[3], halfW, halfH, halfW, halfH);
    }

    // Overlay oscuro elegante para contraste del texto
    const grad = ctx.createLinearGradient(0, 0, 0, heightPx);
    grad.addColorStop(0, 'rgba(15, 23, 42, 0.55)');
    grad.addColorStop(1, 'rgba(15, 23, 42, 0.45)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, widthPx, heightPx);

    return canvas.toDataURL('image/jpeg', 0.85);
  } catch {
    return null;
  }
}

/**
 * Renderiza 1 o más fotos en collage con object-fit: cover y esquinas redondeadas transparentes en PNG (para tarjetas de menú).
 */
function renderCardCollagePng(
  images: HTMLImageElement[],
  widthPx = 640,
  heightPx = 380,
  radiusPx = 28,
): string | null {
  if (!images || images.length === 0 || typeof document === 'undefined') return null;
  try {
    const canvas = document.createElement('canvas');
    canvas.width = widthPx;
    canvas.height = heightPx;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    ctx.clearRect(0, 0, widthPx, heightPx);
    ctx.beginPath();
    ctx.moveTo(radiusPx, 0);
    ctx.lineTo(widthPx - radiusPx, 0);
    ctx.quadraticCurveTo(widthPx, 0, widthPx, radiusPx);
    ctx.lineTo(widthPx, heightPx - radiusPx);
    ctx.quadraticCurveTo(widthPx, heightPx, widthPx - radiusPx, heightPx);
    ctx.lineTo(radiusPx, heightPx);
    ctx.quadraticCurveTo(0, heightPx, 0, heightPx - radiusPx);
    ctx.lineTo(0, radiusPx);
    ctx.quadraticCurveTo(0, 0, radiusPx, 0);
    ctx.closePath();
    ctx.clip();

    const list = images.slice(0, 4);
    const gapPx = 4;
    if (list.length === 1) {
      drawCoverToCtx(ctx, list[0], 0, 0, widthPx, heightPx);
    } else if (list.length === 2) {
      const halfW = (widthPx - gapPx) / 2;
      drawCoverToCtx(ctx, list[0], 0, 0, halfW, heightPx);
      drawCoverToCtx(ctx, list[1], halfW + gapPx, 0, halfW, heightPx);
    } else if (list.length === 3) {
      const halfW = (widthPx - gapPx) / 2;
      const halfH = (heightPx - gapPx) / 2;
      drawCoverToCtx(ctx, list[0], 0, 0, halfW, heightPx);
      drawCoverToCtx(ctx, list[1], halfW + gapPx, 0, halfW, halfH);
      drawCoverToCtx(ctx, list[2], halfW + gapPx, halfH + gapPx, halfW, halfH);
    } else {
      const halfW = (widthPx - gapPx) / 2;
      const halfH = (heightPx - gapPx) / 2;
      drawCoverToCtx(ctx, list[0], 0, 0, halfW, halfH);
      drawCoverToCtx(ctx, list[1], halfW + gapPx, 0, halfW, halfH);
      drawCoverToCtx(ctx, list[2], 0, halfH + gapPx, halfW, halfH);
      drawCoverToCtx(ctx, list[3], halfW + gapPx, halfH + gapPx, halfW, halfH);
    }

    const grad = ctx.createLinearGradient(0, 0, 0, heightPx * 0.45);
    grad.addColorStop(0, 'rgba(15, 23, 42, 0.28)');
    grad.addColorStop(1, 'rgba(15, 23, 42, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, widthPx, heightPx * 0.45);

    return canvas.toDataURL('image/png');
  } catch {
    return null;
  }
}

/**
 * Carga un logo preservando su relación de aspecto y transparencia PNG (sin recortar ni poner fondo).
 */
async function loadContainLogoPng(url?: string | null): Promise<LoadedLogo | null> {
  if (!url) return null;
  const img = await loadHtmlImage(url);
  if (!img || !img.naturalWidth || !img.naturalHeight || typeof document === 'undefined') {
    return null;
  }

  try {
    const maxDim = 320;
    const ratio = img.naturalWidth / img.naturalHeight;
    const w = ratio >= 1 ? maxDim : Math.round(maxDim * ratio);
    const h = ratio >= 1 ? Math.round(maxDim / ratio) : maxDim;

    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    ctx.clearRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);
    return {
      dataUrl: canvas.toDataURL('image/png'),
      aspectRatio: ratio,
    };
  } catch {
    return null;
  }
}

function drawLogoContain(
  doc: jsPDF,
  logo: LoadedLogo | null,
  x: number,
  y: number,
  maxW: number,
  maxH: number,
  alignRight = false,
): number {
  if (!logo) return 0;
  let drawW = maxW;
  let drawH = drawW / logo.aspectRatio;
  if (drawH > maxH) {
    drawH = maxH;
    drawW = drawH * logo.aspectRatio;
  }
  const drawX = alignRight ? x - drawW : x;
  const drawY = y + (maxH - drawH) / 2;
  doc.addImage(logo.dataUrl, 'PNG', drawX, drawY, drawW, drawH);
  return drawW;
}

function sanitizeFileName(name: string): string {
  return (name || 'Plan-Semanal').replace(/[\\/:*?"<>|]/g, '-').trim();
}

/**
 * Exporta un PDF editorial moderno con los menús de cada día del plan,
 * colores primario/secundario del Kin, logos sin fondo/recorte y días en texto (Lunes, Martes...).
 */
export async function exportWeeklyMenusPdf(
  plan: WeeklyTemplate,
  availableMenus: MenuPlan[],
  branding?: KinPdfBranding,
): Promise<void> {
  const summaries = buildDaySummaries(plan, availableMenus).filter((d) => d.cards.length > 0);
  if (summaries.length === 0) return;

  const primary = hexToRgb(branding?.primaryColor, [254, 151, 10]);
  const secondary = hexToRgb(branding?.secondaryColor, primary);
  const bgTint = mixWithWhite(primary, 0.94);
  const softPrimary = mixWithWhite(primary, 0.85);
  const softSecondary = mixWithWhite(secondary, 0.88);
  const kinName = (branding?.kinName || '').trim();

  // Agrupar días con el mismo contenido de menú
  const groups: {
    label: string;
    days: DayMenuSummary[];
    cards: MealCardData[];
    totalKcal: number;
    totalP: number;
    totalC: number;
    totalF: number;
  }[] = [];
  const sigMap = new Map<string, number>();

  for (const day of summaries) {
    const sig = computeMenuSignature(day.cards);
    const existingIdx = sigMap.get(sig);
    if (existingIdx !== undefined) {
      groups[existingIdx].days.push(day);
    } else {
      const letter = String.fromCharCode(65 + groups.length);
      sigMap.set(sig, groups.length);
      groups.push({
        label: `Menú ${letter}`,
        days: [day],
        cards: day.cards,
        totalKcal: day.totalKcal,
        totalP: day.totalP,
        totalC: day.totalC,
        totalF: day.totalF,
      });
    }
  }

  // Cargar logos e imágenes en paralelo
  const uniqueUrls = Array.from(
    new Set(groups.flatMap((g) => g.cards.flatMap((c) => c.coverImageUrls))),
  );

  const [kinLogo, awakinLogo, ...loadedImgs] = await Promise.all([
    loadContainLogoPng(branding?.kinLogoUrl),
    loadContainLogoPng('/icons/intake-active.png'),
    ...uniqueUrls.map(async (url) => [url, await loadHtmlImage(url)] as const),
  ]);

  const htmlImgMap = new Map<string, HTMLImageElement | null>(loadedImgs);
  const cardCollageCache = new Map<string, string | null>();

  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const pageW = doc.internal.pageSize.getWidth(); // 297
  const pageH = doc.internal.pageSize.getHeight(); // 210
  const marginX = 11;
  const usableW = pageW - marginX * 2;

  let isFirstPage = true;

  for (const group of groups) {
    const cols = Math.min(Math.max(1, group.cards.length), 7);
    const gap = cols >= 6 ? 3.2 : cols === 5 ? 4.2 : 5.5;
    const rawCardW = (usableW - gap * (cols - 1)) / cols;
    const cardW = cols <= 3 ? Math.min(rawCardW, 74) : rawCardW;
    const totalRowW = cols * cardW + (cols - 1) * gap;
    const rowStartX = (pageW - totalRowW) / 2;

    const innerWForGroup = cardW - 6;
    const imgH = Math.min(54, Math.round(innerWForGroup * 0.96 * 10) / 10);
    const titleFontSize = cols >= 6 ? 7.8 : cols === 5 ? 8.6 : 9.5;
    const macroLabelSize = cols >= 6 ? 5.2 : cols === 5 ? 5.6 : 6;
    const macroValSize = cols >= 6 ? 7.2 : cols === 5 ? 8.0 : 8.8;
    const ingFontSize = cols >= 6 ? 6.2 : cols === 5 ? 6.8 : 7.5;
    const ingStepSingle = cols >= 6 ? 4.1 : cols === 5 ? 4.4 : 4.8;
    const ingStepDouble = cols >= 6 ? 6.4 : cols === 5 ? 6.8 : 7.2;

    for (let start = 0; start < group.cards.length; start += cols) {
      if (!isFirstPage) {
        doc.addPage('a4', 'landscape');
      }
      isFirstPage = false;

      const slice = group.cards.slice(start, start + cols);
      const sliceRowW = slice.length * cardW + Math.max(0, slice.length - 1) * gap;
      const sliceStartX = slice.length === cols ? rowStartX : (pageW - sliceRowW) / 2;

      // Fondo tintado suave con colores del Kin
      doc.setFillColor(bgTint[0], bgTint[1], bgTint[2]);
      doc.rect(0, 0, pageW, pageH, 'F');

      // Barra superior decorativa (primario + secundario)
      doc.setFillColor(primary[0], primary[1], primary[2]);
      doc.rect(0, 0, pageW * 0.65, 2.2, 'F');
      doc.setFillColor(secondary[0], secondary[1], secondary[2]);
      doc.rect(pageW * 0.65, 0, pageW * 0.35, 2.2, 'F');

      // Tarjeta de Header superior
      const headerY = 5.5;
      const headerH = 22;
      doc.setFillColor(255, 255, 255);
      doc.setDrawColor(softPrimary[0], softPrimary[1], softPrimary[2]);
      doc.roundedRect(marginX, headerY, pageW - marginX * 2, headerH, 3.5, 3.5, 'FD');

      // Logo del Kin a la izquierda (sin cortar, sin fondo)
      let leftTextX = marginX + 5;
      if (kinLogo) {
        const drawnW = drawLogoContain(doc, kinLogo, marginX + 4.5, headerY + 2.5, 20, 17, false);
        if (drawnW > 0) {
          leftTextX = marginX + 4.5 + drawnW + 4;
        }
      }

      // Título de protocolo y plan
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8);
      doc.setTextColor(primary[0], primary[1], primary[2]);
      doc.text(
        kinName ? `PROTOCOLO DE ${kinName.toUpperCase()}` : 'PROTOCOLO NUTRICIONAL',
        leftTextX,
        headerY + 7,
      );

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(13.5);
      doc.setTextColor(15, 23, 42);
      const planTitle = doc.splitTextToSize(plan.name || 'Plan Semanal', 135)[0];
      doc.text(planTitle, leftTextX, headerY + 13.2);

      // Días a aplicar (solo Lunes, Martes, Miércoles...)
      const daysText = group.days.map((d) => d.dayLabel).join(' · ');
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.2);
      doc.setTextColor(100, 116, 139);
      doc.text(`${group.label}  •  Días a aplicar: ${daysText}`, leftTextX, headerY + 18.5);

      // Logo Awakin Intake a la derecha (sin cortar, sin fondo)
      let rightEdgeX = pageW - marginX - 4.5;
      if (awakinLogo) {
        const drawnAwakinW = drawLogoContain(doc, awakinLogo, rightEdgeX, headerY + 3.2, 14, 15.5, true);
        if (drawnAwakinW > 0) {
          rightEdgeX -= drawnAwakinW + 4;
        }
      }

      // Pill resumen de macros diarios a la derecha
      const macroPillW = 66;
      const macroPillH = 14;
      const macroPillX = rightEdgeX - macroPillW;
      const macroPillY = headerY + 4;
      doc.setFillColor(bgTint[0], bgTint[1], bgTint[2]);
      doc.setDrawColor(softPrimary[0], softPrimary[1], softPrimary[2]);
      doc.roundedRect(macroPillX, macroPillY, macroPillW, macroPillH, 3, 3, 'FD');

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(6.5);
      doc.setTextColor(100, 116, 139);
      doc.text('TOTAL DIARIO ESTIMADO', macroPillX + macroPillW / 2, macroPillY + 4.5, {
        align: 'center',
      });

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9);
      doc.setTextColor(15, 23, 42);
      doc.text(
        `${group.totalKcal} kcal  •  ${group.totalP}P  ${group.totalC}C  ${group.totalF}G`,
        macroPillX + macroPillW / 2,
        macroPillY + 10.5,
        { align: 'center' },
      );

      // Grid de tarjetas de comida (columnas dinámicas para caber en 1 slide)
      const cardsTopY = headerY + headerH + 5;
      const cardBottomY = pageH - 10;
      const cardH = cardBottomY - cardsTopY;

      slice.forEach((card, idx) => {
        const x = sliceStartX + idx * (cardW + gap);

        // Sombra sutil
        doc.setFillColor(226, 232, 240);
        doc.roundedRect(x + 0.6, cardsTopY + 0.8, cardW, cardH, 3.8, 3.8, 'F');

        // Contenedor principal blanco
        doc.setFillColor(255, 255, 255);
        doc.setDrawColor(226, 232, 240);
        doc.roundedRect(x, cardsTopY, cardW, cardH, 3.8, 3.8, 'FD');

        const innerPad = 3;
        const innerW = cardW - innerPad * 2;
        const imgX = x + innerPad;
        const imgY = cardsTopY + innerPad;

        // Imagen cover/collage grande y sin distorsión o placeholder estilizado con colores del Kin
        const cacheKey = `${cols}|${card.coverImageUrls.join('|')}`;
        let imgData: string | null = null;
        if (card.coverImageUrls.length > 0) {
          if (cardCollageCache.has(cacheKey)) {
            imgData = cardCollageCache.get(cacheKey) || null;
          } else {
            const imgs = card.coverImageUrls
              .map((u) => htmlImgMap.get(u))
              .filter((im): im is HTMLImageElement => Boolean(im));
            const canvasH = Math.round(640 * (imgH / innerW));
            imgData = renderCardCollagePng(imgs, 640, canvasH, 28);
            cardCollageCache.set(cacheKey, imgData);
          }
        }
        if (imgData) {
          doc.addImage(imgData, 'PNG', imgX, imgY, innerW, imgH);
        } else {
          doc.setFillColor(softSecondary[0], softSecondary[1], softSecondary[2]);
          doc.roundedRect(imgX, imgY, innerW, imgH, 3, 3, 'F');
          if (awakinLogo) {
            drawLogoContain(
              doc,
              awakinLogo,
              imgX + innerW / 2 - 7,
              imgY + imgH / 2 - 7,
              14,
              14,
              false,
            );
          } else {
            doc.setFont('helvetica', 'bold');
            doc.setFontSize(8);
            doc.setTextColor(secondary[0], secondary[1], secondary[2]);
            doc.text('Ingrediente Directo', imgX + innerW / 2, imgY + imgH / 2 + 1, {
              align: 'center',
            });
          }
        }

        // Badge Meal Type flotante
        const badgeColor = MEAL_COLORS[card.mealType] || primary;
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(6.8);
        const badgeW = Math.min(innerW - 4, doc.getTextWidth(card.mealLabel) + 7);
        doc.setFillColor(badgeColor[0], badgeColor[1], badgeColor[2]);
        doc.roundedRect(imgX + 2.5, imgY + 2.5, badgeW, 5.2, 2.4, 2.4, 'F');
        doc.setTextColor(255, 255, 255);
        doc.text(card.mealLabel, imgX + 2.5 + badgeW / 2, imgY + 6.1, { align: 'center' });

        // Título del platillo
        let curY = imgY + imgH + 4.2;
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(titleFontSize);
        doc.setTextColor(15, 23, 42);
        const titleLines = doc.splitTextToSize(card.title, innerW).slice(0, 2);
        doc.text(titleLines, imgX + innerW / 2, curY, { align: 'center' });
        curY += cols >= 5 ? 8.5 : 9.5;

        // Caja de macros (PROT | CARB | GRAS | KCAL)
        const macroBoxH = cols >= 6 ? 12 : 13.5;
        doc.setFillColor(248, 250, 252);
        doc.setDrawColor(226, 232, 240);
        doc.roundedRect(imgX, curY, innerW, macroBoxH, 2.5, 2.5, 'FD');

        const colW = innerW / 4;
        const macroCols = [
          { label: 'PROT', val: `${card.protein}g`, color: [37, 99, 235] as Rgb },
          { label: 'CARB', val: `${card.carbs}g`, color: [217, 119, 6] as Rgb },
          { label: 'GRAS', val: `${card.fats}g`, color: [225, 29, 72] as Rgb },
          { label: 'KCAL', val: `~${card.calories}`, color: [15, 23, 42] as Rgb },
        ];
        macroCols.forEach((mc, mIdx) => {
          if (mIdx > 0) {
            doc.setDrawColor(226, 232, 240);
            doc.line(imgX + mIdx * colW, curY + 2.5, imgX + mIdx * colW, curY + macroBoxH - 2.5);
          }
          const cx = imgX + mIdx * colW + colW / 2;
          doc.setFont('helvetica', 'bold');
          doc.setFontSize(macroLabelSize);
          doc.setTextColor(148, 163, 184);
          doc.text(mc.label, cx, curY + 4.3, { align: 'center' });

          doc.setFont('helvetica', 'bold');
          doc.setFontSize(macroValSize);
          doc.setTextColor(mc.color[0], mc.color[1], mc.color[2]);
          doc.text(mc.val, cx, curY + (cols >= 6 ? 9.5 : 10.5), { align: 'center' });
        });

        curY += macroBoxH + 3.5;

        // Subtítulo Ingredientes
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(cols >= 6 ? 6.2 : 6.8);
        doc.setTextColor(primary[0], primary[1], primary[2]);
        doc.text('INGREDIENTES', imgX, curY);
        doc.setDrawColor(softPrimary[0], softPrimary[1], softPrimary[2]);
        doc.line(imgX + (cols >= 6 ? 18 : 20), curY - 1, imgX + innerW, curY - 1);
        curY += 4.2;

        // Lista de ingredientes limpia
        const maxIngY = cardsTopY + cardH - 3.5;
        for (let iIdx = 0; iIdx < card.ingredients.length; iIdx++) {
          const ing = card.ingredients[iIdx];
          if (curY > maxIngY) break;

          doc.setFont('helvetica', 'bold');
          doc.setFontSize(ingFontSize);
          doc.setTextColor(15, 23, 42);
          const qtyW = doc.getTextWidth(ing.qtyText) + 1.5;
          doc.text(ing.qtyText, imgX + innerW, curY, { align: 'right' });

          doc.setFont('helvetica', 'normal');
          doc.setFontSize(ingFontSize);
          doc.setTextColor(51, 65, 85);
          const nameLines = doc.splitTextToSize(ing.name, innerW - qtyW - 1.5).slice(0, 2);
          doc.text(nameLines, imgX, curY);

          const step = nameLines.length > 1 ? ingStepDouble : ingStepSingle;
          if (iIdx < card.ingredients.length - 1 && curY + step < maxIngY) {
            doc.setDrawColor(241, 245, 249);
            doc.line(imgX, curY + step - 2.3, imgX + innerW, curY + step - 2.3);
          }
          curY += step;
        }
      });

      // Footer sutil
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7);
      doc.setTextColor(148, 163, 184);
      doc.text(
        kinName ? `${kinName} • Powered by Awakin Intake` : 'Awakin Intake',
        pageW / 2,
        pageH - 4,
        { align: 'center' },
      );
    }
  }

  doc.save(`Menus-${sanitizeFileName(plan.name)}.pdf`);
}

/**
 * Exporta un PDF en formato tabla semanal (Lunes a Domingo x Meal Types) con branding del Kin.
 */
export async function exportWeeklyScheduleTablePdf(
  plan: WeeklyTemplate,
  availableMenus: MenuPlan[],
  branding?: KinPdfBranding,
): Promise<void> {
  const summaries = buildDaySummaries(plan, availableMenus);
  const activeMeals = MEAL_ORDER.filter((mType) =>
    summaries.some((d) => d.cards.some((c) => c.mealType === mType)),
  );
  const rowsToRender = activeMeals.length > 0 ? activeMeals : ['BREAKFAST', 'LUNCH', 'DINNER'];

  const primary = hexToRgb(branding?.primaryColor, [254, 151, 10]);
  const secondary = hexToRgb(branding?.secondaryColor, primary);
  const bgTint = mixWithWhite(primary, 0.95);
  const softPrimary = mixWithWhite(primary, 0.85);
  const kinName = (branding?.kinName || '').trim();

  const uniqueCoverUrls = Array.from(
    new Set(summaries.flatMap((d) => d.cards.flatMap((c) => c.coverImageUrls))),
  );

  const [kinLogo, awakinLogo, ...loadedImgs] = await Promise.all([
    loadContainLogoPng(branding?.kinLogoUrl),
    loadContainLogoPng('/icons/intake-active.png'),
    ...uniqueCoverUrls.map(async (url) => [url, await loadHtmlImage(url)] as const),
  ]);

  const htmlImgMap = new Map<string, HTMLImageElement | null>(loadedImgs);
  const collageCache = new Map<string, string | null>();

  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const pageW = doc.internal.pageSize.getWidth(); // 297
  const pageH = doc.internal.pageSize.getHeight(); // 210
  const marginX = 8;
  const mealColW = 26;
  const dayColW = (pageW - marginX * 2 - mealColW) / 7;

  // Fondo tintado suave
  doc.setFillColor(bgTint[0], bgTint[1], bgTint[2]);
  doc.rect(0, 0, pageW, pageH, 'F');

  // Barra superior
  doc.setFillColor(primary[0], primary[1], primary[2]);
  doc.rect(0, 0, pageW * 0.65, 2, 'F');
  doc.setFillColor(secondary[0], secondary[1], secondary[2]);
  doc.rect(pageW * 0.65, 0, pageW * 0.35, 2, 'F');

  // Header
  let textStartX = marginX;
  if (kinLogo) {
    const drawnW = drawLogoContain(doc, kinLogo, marginX, 4, 16, 12, false);
    if (drawnW > 0) textStartX = marginX + drawnW + 3.5;
  }

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(primary[0], primary[1], primary[2]);
  doc.text(
    kinName ? `PROTOCOLO DE ${kinName.toUpperCase()}` : 'CRONOGRAMA SEMANAL',
    textStartX,
    8.5,
  );

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.setTextColor(15, 23, 42);
  doc.text(plan.name || 'Cronograma Semanal', textStartX, 14.5);

  if (awakinLogo) {
    drawLogoContain(doc, awakinLogo, pageW - marginX, 4.5, 12, 11.5, true);
  }

  // Cabecera de tabla
  let curY = 19;
  const headerH = 8.5;
  doc.setFillColor(15, 23, 42);
  doc.roundedRect(marginX, curY, pageW - marginX * 2, headerH, 2, 2, 'F');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.8);
  doc.setTextColor(255, 255, 255);
  doc.text('COMIDA', marginX + mealColW / 2, curY + 5.6, { align: 'center' });

  DAY_LABELS.forEach((dayName, idx) => {
    const cx = marginX + mealColW + idx * dayColW + dayColW / 2;
    doc.text(dayName.toUpperCase(), cx, curY + 5.6, { align: 'center' });
  });

  curY += headerH + 1;

  const footerSummaryH = 11.5;
  const availableBodyH = pageH - curY - footerSummaryH - 8;
  const rowH = Math.max(22, Math.min(34, availableBodyH / rowsToRender.length));

  for (let rIdx = 0; rIdx < rowsToRender.length; rIdx++) {
    const mType = rowsToRender[rIdx];
    const mealLabel = MEAL_LABELS[mType] || mType;

    if (curY + rowH > pageH - footerSummaryH - 6) {
      doc.addPage('a4', 'landscape');
      curY = 12;
    }

    const badgeColor = MEAL_COLORS[mType] || primary;
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(226, 232, 240);
    doc.rect(marginX, curY, mealColW, rowH, 'FD');

    doc.setFillColor(badgeColor[0], badgeColor[1], badgeColor[2]);
    doc.roundedRect(marginX + 2, curY + 3, mealColW - 4, 5.5, 1.5, 1.5, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.6);
    doc.setTextColor(255, 255, 255);
    doc.text(mealLabel, marginX + mealColW / 2, curY + 6.7, { align: 'center' });

    for (let dIdx = 0; dIdx < 7; dIdx++) {
      const x = marginX + mealColW + dIdx * dayColW;
      const dayCards = summaries[dIdx].cards.filter((c) => c.mealType === mType);

      const cellUrls = dayCards.flatMap((c) => c.coverImageUrls);
      const cacheKey = cellUrls.join('|');
      let cellBgData: string | null = null;
      if (cellUrls.length > 0) {
        if (collageCache.has(cacheKey)) {
          cellBgData = collageCache.get(cacheKey) || null;
        } else {
          const imgs = cellUrls
            .map((u) => htmlImgMap.get(u))
            .filter((im): im is HTMLImageElement => Boolean(im));
          cellBgData = renderCellCollageBgPng(imgs, 360, Math.round(rowH * 10));
          collageCache.set(cacheKey, cellBgData);
        }
      }

      if (cellBgData) {
        doc.addImage(cellBgData, 'JPEG', x, curY, dayColW, rowH);
        doc.setDrawColor(226, 232, 240);
        doc.rect(x, curY, dayColW, rowH, 'S');
      } else {
        doc.setFillColor(255, 255, 255);
        doc.setDrawColor(226, 232, 240);
        doc.rect(x, curY, dayColW, rowH, 'FD');
      }

      if (dayCards.length === 0) {
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(7);
        doc.setTextColor(148, 163, 184);
        doc.text('—', x + dayColW / 2, curY + rowH / 2, { align: 'center' });
        continue;
      }

      const hasPhotoBg = Boolean(cellBgData);
      let ty = curY + 4;
      const maxCellY = curY + rowH - 2;
      for (const card of dayCards) {
        if (ty > maxCellY) break;
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(6.8);
        if (hasPhotoBg) {
          doc.setTextColor(255, 255, 255);
        } else {
          doc.setTextColor(15, 23, 42);
        }
        const titleLines = doc.splitTextToSize(card.title, dayColW - 3).slice(0, 2);
        doc.text(titleLines, x + 1.5, ty);
        ty += titleLines.length * 3 + 0.5;

        if (ty <= maxCellY) {
          doc.setFont('helvetica', 'bold');
          doc.setFontSize(6);
          if (hasPhotoBg) {
            doc.setTextColor(253, 224, 71); // amarillo brillante legible sobre overlay oscuro
          } else {
            doc.setTextColor(primary[0], primary[1], primary[2]);
          }
          doc.text(
            `${card.calories} kcal • ${card.protein}P/${card.carbs}C/${card.fats}G`,
            x + 1.5,
            ty,
          );
          ty += 3.2;
        }

        for (const ing of card.ingredients) {
          if (ty > maxCellY) break;
          doc.setFont('helvetica', 'normal');
          doc.setFontSize(card.ingredients.length > 6 ? 5.3 : 5.7);
          if (hasPhotoBg) {
            doc.setTextColor(241, 245, 249);
          } else {
            doc.setTextColor(71, 85, 105);
          }
          const line = `• ${ing.name} (${ing.qtyText})`;
          const clipped = doc.splitTextToSize(line, dayColW - 3)[0];
          doc.text(clipped, x + 1.5, ty);
          ty += card.ingredients.length > 6 ? 2.35 : 2.65;
        }
        ty += 1;
      }
    }

    curY += rowH;
  }

  // Fila resumen de totales diarios
  doc.setFillColor(softPrimary[0], softPrimary[1], softPrimary[2]);
  doc.setDrawColor(primary[0], primary[1], primary[2]);
  doc.rect(marginX, curY, mealColW, footerSummaryH, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7);
  doc.setTextColor(15, 23, 42);
  doc.text('TOTAL DÍA', marginX + mealColW / 2, curY + 6.8, { align: 'center' });

  summaries.forEach((day, dIdx) => {
    const x = marginX + mealColW + dIdx * dayColW;
    doc.setFillColor(softPrimary[0], softPrimary[1], softPrimary[2]);
    doc.setDrawColor(203, 213, 225);
    doc.rect(x, curY, dayColW, footerSummaryH, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.2);
    doc.setTextColor(15, 23, 42);
    doc.text(`${day.totalKcal} kcal`, x + dayColW / 2, curY + 4.5, { align: 'center' });

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.2);
    doc.setTextColor(51, 65, 85);
    doc.text(
      `${day.totalP}P • ${day.totalC}C • ${day.totalF}G`,
      x + dayColW / 2,
      curY + 8.5,
      { align: 'center' },
    );
  });

  doc.save(`Cronograma-${sanitizeFileName(plan.name)}.pdf`);
}
