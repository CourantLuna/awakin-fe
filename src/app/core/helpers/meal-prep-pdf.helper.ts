import { jsPDF } from 'jspdf';
import { fetchImageAsDataUrl, loadHtmlImage } from './image-data-url.helper';
import { ShoppingListPdfBranding } from './shopping-list.helper';

export interface MealPrepPdfPhotoItem {
  url: string;
  label?: string;
  sourceDay?: number;
}

export interface MealPrepPdfAllocation {
  recipeName: string;
  mealType?: string;
  totalTuppers: number;
  gramsPerTupper: number;
  qtyPerTupper: number;
  totalGrams: number;
  totalQty: number;
  actualPerTupperG?: number | null;
}

export interface MealPrepPdfItem {
  name: string;
  group: 'batch_cook' | 'discrete' | 'fresh_serve';
  planState: 'raw' | 'cooked' | 'neutral';
  totalPlanGrams: number;
  gramsPerDay: number;
  totalTuppers?: number;
  totalQty: number;
  qtyPerDay: number;
  unit: string;
  mode: 'g' | 'portions';
  estimatedRawTotalG: number | null;
  estimatedCookedTotalG: number | null;
  estimatedCookedPerTupperG: number | null;
  actualCookedTotalG?: number | null;
  actualPerTupperG?: number | null;
  tip?: string;
  checked?: boolean;
  allocations?: MealPrepPdfAllocation[];
}

export interface MealPrepPdfPayload {
  title: string;
  subtitle?: string;
  days: number;
  isWeeklyBatch?: boolean;
  kcalPerDay?: number;
  proteinPerDay?: number;
  carbsPerDay?: number;
  fatPerDay?: number;
  items: MealPrepPdfItem[];
  instructions?: string[];
  photoItems?: MealPrepPdfPhotoItem[];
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

function sanitizePdfText(text: string | null | undefined): string {
  if (!text) return '';
  // Remover emojis / símbolos fuera de Latin-1 que Helvetica de jsPDF no dibuja bien
  return String(text)
    .replace(/[\u{1F000}-\u{1FFFF}\u{2600}-\u{27BF}]/gu, '')
    .replace(/≈/g, '~')
    .replace(/×/g, 'x')
    .replace(/→/g, '->')
    .replace(/\s+/g, ' ')
    .trim();
}

function formatQty(val: number): string {
  return Number.isInteger(val) ? String(val) : String(Math.round(val * 100) / 100);
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function withTimeout<T>(promise: Promise<T>, ms: number, fallback: T): Promise<T> {
  return new Promise((resolve) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        resolve(fallback);
      }
    }, ms);
    promise
      .then((val) => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          resolve(val);
        }
      })
      .catch(() => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          resolve(fallback);
        }
      });
  });
}

async function loadPdfLogoPng(url?: string | null): Promise<{ dataUrl: string; aspectRatio: number } | null> {
  if (!url) return null;
  try {
    let source = url;
    if (/^https?:\/\//i.test(url)) {
      const converted = await withTimeout(fetchImageAsDataUrl(url), 3500, null);
      if (!converted) return null;
      source = converted;
    }
    const img = await loadHtmlImage(source, 2500);
    if (!img) return null;
    const w = img.naturalWidth || img.width || 128;
    const h = img.naturalHeight || img.height || 128;
    const maxDim = 220;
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

async function loadCorsSafeImage(url: string): Promise<HTMLImageElement | null> {
  if (!url) return null;
  try {
    let src = url;
    if (/^https?:\/\//i.test(url)) {
      const converted = await withTimeout(fetchImageAsDataUrl(url), 3500, null);
      if (!converted) return null;
      src = converted;
    }
    const img = await loadHtmlImage(src, 2500);
    if (img && (img.naturalWidth || img.width) > 0) return img;
    return null;
  } catch {
    return null;
  }
}

/**
 * Fondo del header banner con la imagen "Comidas" del Kin (object-cover) + scrim oscuro de alto contraste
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

    // Fondo blanco exterior para que las esquinas redondeadas en JPEG no salgan negras
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, W, H);

    drawRoundedRectPath(ctx, 0, 0, W, H, R);
    ctx.clip();

    const darkP = darkenRgb(primary, 0.72);
    const darkS = darkenRgb(secondary, 0.78);
    const baseGrad = ctx.createLinearGradient(0, 0, W, H);
    baseGrad.addColorStop(0, `rgb(${darkP[0]}, ${darkP[1]}, ${darkP[2]})`);
    baseGrad.addColorStop(1, `rgb(${darkS[0]}, ${darkS[1]}, ${darkS[2]})`);
    ctx.fillStyle = baseGrad;
    ctx.fillRect(0, 0, W, H);

    if (bannerUrl) {
      const img = await loadCorsSafeImage(bannerUrl);
      if (img) {
        const iw = img.naturalWidth || img.width;
        const ih = img.naturalHeight || img.height;
        const scale = Math.max(W / iw, H / ih);
        const dw = iw * scale;
        const dh = ih * scale;
        const dx = (W - dw) / 2;
        const dy = (H - dh) / 2;
        ctx.drawImage(img, dx, dy, dw, dh);

        const overlayGrad = ctx.createLinearGradient(0, 0, W, H);
        overlayGrad.addColorStop(
          0,
          `rgba(${Math.round(darkP[0] * 0.4)}, ${Math.round(darkP[1] * 0.4)}, ${Math.round(darkP[2] * 0.4)}, 0.80)`
        );
        overlayGrad.addColorStop(0.55, 'rgba(12, 10, 9, 0.68)');
        overlayGrad.addColorStop(
          1,
          `rgba(${Math.round(darkS[0] * 0.45)}, ${Math.round(darkS[1] * 0.45)}, ${Math.round(darkS[2] * 0.45)}, 0.82)`
        );
        ctx.fillStyle = overlayGrad;
        ctx.fillRect(0, 0, W, H);
      }
    }

    const barH = 10;
    const barGrad = ctx.createLinearGradient(0, H - barH, W, H - barH);
    barGrad.addColorStop(0, `rgb(${primary[0]}, ${primary[1]}, ${primary[2]})`);
    barGrad.addColorStop(1, `rgb(${secondary[0]}, ${secondary[1]}, ${secondary[2]})`);
    ctx.fillStyle = barGrad;
    ctx.fillRect(0, H - barH, W, barH);

    return canvas.toDataURL('image/jpeg', 0.88);
  } catch {
    return null;
  }
}

/**
 * Genera un banner collage dinámico SIN espacios entre fotos (filas y columnas adaptables
 * como los cards de menús y recetarios, hasta 8 fotos), sin nombres de recetas y con
 * scrim oscuro inferior listo para mostrar los KPIs en overlay.
 */
async function buildPhotoCollageDataUrl(
  photoItems: MealPrepPdfPhotoItem[] | undefined,
  primary: PdfRgb
): Promise<{ dataUrl: string; heightMm: number } | null> {
  if (typeof document === 'undefined' || !photoItems || photoItems.length === 0) return null;

  const uniqueMap = new Map<string, MealPrepPdfPhotoItem>();
  for (const item of photoItems) {
    const cleanUrl = String(item?.url || '').trim();
    if (!cleanUrl || uniqueMap.has(cleanUrl)) continue;
    uniqueMap.set(cleanUrl, { url: cleanUrl });
  }
  const allUnique = Array.from(uniqueMap.values());
  if (allUnique.length === 0) return null;

  const MAX_TILES = 8;
  const toLoad = allUnique.slice(0, MAX_TILES);
  const extraCount = Math.max(0, allUnique.length - MAX_TILES);

  const loaded = (
    await Promise.all(
      toLoad.map(async (item) => {
        const img = await loadCorsSafeImage(item.url);
        return img || null;
      })
    )
  ).filter((x): x is HTMLImageElement => x !== null);

  if (loaded.length === 0) return null;

  try {
    const count = loaded.length;
    const W = 1200;
    const H = count <= 2 ? 270 : 320;
    const R = 24;

    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    // Fondo blanco exterior para esquinas redondeadas limpias en JPEG
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, W, H);

    ctx.save();
    drawRoundedRectPath(ctx, 0, 0, W, H, R);
    ctx.clip();

    ctx.fillStyle = '#1c1917';
    ctx.fillRect(0, 0, W, H);

    // Calcular rectángulos dinámicos (filas y columnas sin espacios entre sí)
    const rects: Array<{ x: number; y: number; w: number; h: number }> = [];
    if (count === 1) {
      rects.push({ x: 0, y: 0, w: W, h: H });
    } else if (count === 2) {
      rects.push({ x: 0, y: 0, w: W / 2, h: H });
      rects.push({ x: W / 2, y: 0, w: W / 2, h: H });
    } else if (count === 3) {
      rects.push({ x: 0, y: 0, w: W / 2, h: H });
      rects.push({ x: W / 2, y: 0, w: W / 2, h: H / 2 });
      rects.push({ x: W / 2, y: H / 2, w: W / 2, h: H / 2 });
    } else if (count === 4) {
      for (let r = 0; r < 2; r++) {
        for (let c = 0; c < 2; c++) {
          rects.push({ x: (c * W) / 2, y: (r * H) / 2, w: W / 2, h: H / 2 });
        }
      }
    } else if (count === 5) {
      // Fila superior: 2 fotos · Fila inferior: 3 fotos (como DynamicMenuCollageComponent)
      for (let c = 0; c < 2; c++) rects.push({ x: (c * W) / 2, y: 0, w: W / 2, h: H / 2 });
      for (let c = 0; c < 3; c++) rects.push({ x: (c * W) / 3, y: H / 2, w: W / 3, h: H / 2 });
    } else if (count === 6) {
      // 3 columnas x 2 filas
      for (let r = 0; r < 2; r++) {
        for (let c = 0; c < 3; c++) {
          rects.push({ x: (c * W) / 3, y: (r * H) / 2, w: W / 3, h: H / 2 });
        }
      }
    } else if (count === 7) {
      // Fila superior: 3 fotos · Fila inferior: 4 fotos
      for (let c = 0; c < 3; c++) rects.push({ x: (c * W) / 3, y: 0, w: W / 3, h: H / 2 });
      for (let c = 0; c < 4; c++) rects.push({ x: (c * W) / 4, y: H / 2, w: W / 4, h: H / 2 });
    } else {
      // 8 fotos: 4 columnas x 2 filas
      for (let r = 0; r < 2; r++) {
        for (let c = 0; c < 4; c++) {
          rects.push({ x: (c * W) / 4, y: (r * H) / 2, w: W / 4, h: H / 2 });
        }
      }
    }

    loaded.forEach((img, idx) => {
      const rect = rects[idx];
      if (!rect) return;
      ctx.save();
      ctx.beginPath();
      ctx.rect(rect.x, rect.y, rect.w + 0.6, rect.h + 0.6);
      ctx.clip();

      const iw = img.naturalWidth || img.width;
      const ih = img.naturalHeight || img.height;
      const scale = Math.max(rect.w / iw, rect.h / ih);
      const dw = iw * scale;
      const dh = ih * scale;
      const dx = rect.x + (rect.w - dw) / 2;
      const dy = rect.y + (rect.h - dh) / 2;
      ctx.drawImage(img, dx, dy, dw, dh);
      ctx.restore();
    });

    // Gradiente oscuro inferior elegante para legibilidad de los KPIs en overlay
    const scrim = ctx.createLinearGradient(0, 0, 0, H);
    scrim.addColorStop(0, 'rgba(12, 10, 9, 0.12)');
    scrim.addColorStop(0.42, 'rgba(12, 10, 9, 0.28)');
    scrim.addColorStop(0.72, 'rgba(12, 10, 9, 0.78)');
    scrim.addColorStop(1, 'rgba(12, 10, 9, 0.92)');
    ctx.fillStyle = scrim;
    ctx.fillRect(0, 0, W, H);

    // Badge "+N más" discreto en esquina superior derecha si hay más de 8 recetas
    if (extraCount > 0) {
      const badgeText = `+${extraCount} platos`;
      ctx.font = '800 18px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif';
      const bw = ctx.measureText(badgeText).width + 24;
      const bh = 30;
      const bx = W - bw - 14;
      const by = 14;
      drawRoundedRectPath(ctx, bx, by, bw, bh, 15);
      ctx.fillStyle = `rgba(${primary[0]}, ${primary[1]}, ${primary[2]}, 0.92)`;
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.textBaseline = 'middle';
      ctx.fillText(badgeText, bx + 12, by + bh / 2 + 1);
    }

    ctx.restore();

    const usableWidthMm = 210 - 28;
    const heightMm = Math.round((H / W) * usableWidthMm * 10) / 10;
    return { dataUrl: canvas.toDataURL('image/jpeg', 0.88), heightMm };
  } catch {
    return null;
  }
}

function drawCheckbox(doc: jsPDF, x: number, yBaseline: number, checked: boolean, primaryRgb: PdfRgb) {
  const boxSize = 3.4;
  const boxY = yBaseline - 2.8;
  const border = checked ? primaryRgb : ([156, 163, 175] as PdfRgb);
  doc.setDrawColor(border[0], border[1], border[2]);
  doc.setLineWidth(0.38);
  doc.rect(x, boxY, boxSize, boxSize);

  if (checked) {
    doc.setDrawColor(primaryRgb[0], primaryRgb[1], primaryRgb[2]);
    doc.setLineWidth(0.55);
    doc.line(x + 0.7, boxY + 1.8, x + 1.45, boxY + 2.65);
    doc.line(x + 1.45, boxY + 2.65, x + 2.8, boxY + 0.85);
  }
}

/**
 * Genera el PDF A4 de la Guía de Meal Prep con branding del Kin + collage dinámico de fotos
 */
export async function generateMealPrepPdf(
  payload: MealPrepPdfPayload,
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

  const primaryRgb = parseHexRgb(branding?.primaryColor, [245, 158, 11]);
  const secondaryRgb = parseHexRgb(branding?.secondaryColor, [16, 185, 129]);
  const softPrimaryTint = mixRgbWithWhite(primaryRgb, 0.88);
  const softSecondaryTint = mixRgbWithWhite(secondaryRgb, 0.9);
  const darkPrimary = darkenRgb(primaryRgb, 0.25);
  const darkSecondary = darkenRgb(secondaryRgb, 0.28);

  const kinName = sanitizePdfText(branding?.kinName);
  const displayBrand = kinName ? kinName.toUpperCase() : 'AWAKIN PROTOCOL';
  const coachList = (branding?.coachNames || []).map((n) => sanitizePdfText(n)).filter(Boolean);
  const coachLabel =
    coachList.length > 1
      ? `Coaches: ${coachList.join(' · ')}`
      : coachList.length === 1
        ? `Coach: ${coachList[0]}`
        : '';

  const dateFormatted = new Intl.DateTimeFormat('es-ES', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(new Date());

  const cleanTitle = sanitizePdfText(payload.title) || 'Guía de Meal Prep';
  const cleanSubtitle = sanitizePdfText(payload.subtitle);
  const days = Math.max(1, payload.days);
  const batchUnitLabel = payload.isWeeklyBatch
    ? `${days} ${days === 1 ? 'semana (7 días)' : 'semanas'}`
    : `${days} ${days === 1 ? 'día / tupper' : 'días / tuppers'}`;

  // Cargar en paralelo banner Comidas, logos transparentes y collage dinámico de fotos (con timeout global seguro)
  const [bannerBgDataUrl, kinLogoImg, intakeIconImg, collage] = await withTimeout(
    Promise.all([
      buildBannerBackgroundDataUrl(branding?.mealsBannerUrl, primaryRgb, secondaryRgb),
      loadPdfLogoPng(branding?.kinLogoUrl),
      loadPdfLogoPng(branding?.intakeIconUrl || '/icons/intake-active.png'),
      buildPhotoCollageDataUrl(payload.photoItems, primaryRgb),
    ]),
    5500,
    [null, null, null, null]
  );

  let y = margin;

  function drawHeader(isFirstPage: boolean) {
    if (isFirstPage) {
      const bannerH = 44;

      if (bannerBgDataUrl) {
        doc.addImage(bannerBgDataUrl, 'JPEG', margin, y, usableWidth, bannerH);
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

      // Logo del Kin (transparente, sin fondo blanco)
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

      // Icono Intake Active (transparente, sin fondo blanco)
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
      const subtitleTag = kinName ? 'AWAKIN INTAKE · GUÍA DE MEAL PREP' : 'CALCULADORA Y GUÍA DE MEAL PREP';
      doc.text(subtitleTag, cursorX, topRowY + 9.8);

      // Fecha + cantidad de tuppers/días a la derecha
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.5);
      doc.setTextColor(255, 255, 255);
      doc.text(dateFormatted, margin + usableWidth - padX, topRowY + 4.5, { align: 'right' });

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.5);
      doc.setTextColor(229, 231, 235);
      doc.text(batchUnitLabel, margin + usableWidth - padX, topRowY + 9.2, { align: 'right' });

      // Título principal del Meal Prep
      const titleY = y + 23.5;
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(11);
      doc.setTextColor(255, 255, 255);
      const splitTitle = doc.splitTextToSize(cleanTitle.toUpperCase(), usableWidth - padX * 2).slice(0, 2);
      doc.text(splitTitle, margin + padX, titleY);

      // Pie del banner: Subtítulo/Origen izquierda y Coach(es) derecha
      const metaY = y + bannerH - 5.2;
      const originText = cleanSubtitle || (branding?.athleteName ? `Atleta: ${sanitizePdfText(branding.athleteName)}` : '');
      if (originText) {
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(7.8);
        doc.setTextColor(229, 231, 235);
        const maxOriginW = coachLabel ? usableWidth * 0.54 : usableWidth - padX * 2;
        const originLine = doc.splitTextToSize(originText, maxOriginW)[0] || '';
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

      y += bannerH + 5;
      return;
    }

    // Encabezado compacto para páginas de continuación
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
    doc.text(dateFormatted, pageWidth - margin, y, { align: 'right' });
    y += 5;

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(darkPrimary[0], darkPrimary[1], darkPrimary[2]);
    const contTitle = doc.splitTextToSize(`${cleanTitle.toUpperCase()} (CONTINUACIÓN)`, usableWidth)[0] || '';
    doc.text(contTitle, margin, y);
    y += 4;

    doc.setDrawColor(229, 231, 235);
    doc.setLineWidth(0.35);
    doc.line(margin, y, pageWidth - margin, y);
    y += 5.5;
  }

  function ensureSpace(neededMm: number) {
    if (y + neededMm > pageHeight - 16) {
      doc.addPage();
      y = margin;
      drawHeader(false);
    }
  }

  function drawSectionHeader(title: string, badge: string, accent: 'primary' | 'secondary' = 'primary') {
    ensureSpace(16);
    const bg = accent === 'primary' ? softPrimaryTint : softSecondaryTint;
    const bar = accent === 'primary' ? primaryRgb : secondaryRgb;
    const txt = accent === 'primary' ? darkPrimary : darkSecondary;

    doc.setFillColor(bg[0], bg[1], bg[2]);
    doc.roundedRect(margin, y - 4, usableWidth, 6.6, 1.4, 1.4, 'F');
    doc.setFillColor(bar[0], bar[1], bar[2]);
    doc.roundedRect(margin, y - 4, 2.2, 6.6, 0.8, 0.8, 'F');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(txt[0], txt[1], txt[2]);
    doc.text(title.toUpperCase(), margin + 4.5, y + 0.1);

    if (badge) {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.5);
      doc.setTextColor(107, 114, 128);
      doc.text(badge, margin + usableWidth - 2.5, y + 0.1, { align: 'right' });
    }
    y += 6.2;
  }

  // 1. HEADER DEL KIN
  drawHeader(true);

  // 2. PREPARAR KPIS (LOTE · INGREDIENTES · PROMEDIO/DÍA · MACROS/DÍA)
  const lightPrimAccent = mixRgbWithWhite(primaryRgb, 0.55);
  const lightSecAccent = mixRgbWithWhite(secondaryRgb, 0.55);

  const kpiCards: Array<{ label: string; value: string; accent?: PdfRgb; overlayAccent?: PdfRgb }> = [
    {
      label: payload.isWeeklyBatch ? 'LOTE SEMANAL' : 'CANTIDAD / LOTE',
      value: batchUnitLabel,
      accent: darkPrimary,
      overlayAccent: lightPrimAccent,
    },
    {
      label: 'INGREDIENTES',
      value: `${payload.items.length} ${payload.items.length === 1 ? 'ítem' : 'ítems'}`,
    },
  ];

  if (payload.kcalPerDay && payload.kcalPerDay > 0) {
    kpiCards.push({
      label: payload.isWeeklyBatch ? 'PROMEDIO / DÍA' : 'KCAL / TUPPER',
      value: `${Math.round(payload.kcalPerDay)} kcal`,
      accent: darkSecondary,
      overlayAccent: lightSecAccent,
    });
  }

  if (payload.proteinPerDay != null) {
    kpiCards.push({
      label: payload.isWeeklyBatch ? 'MACROS / DÍA' : 'MACROS / TUPPER',
      value: `${Math.round(payload.proteinPerDay)}P · ${Math.round(payload.carbsPerDay || 0)}C · ${Math.round(payload.fatPerDay || 0)}G`,
    });
  }

  // 3. COLLAGE DINÁMICO SIN ESPACIOS CON KPIS OVERLAY (o fila de tarjetas fallback si no hay fotos)
  if (collage) {
    doc.addImage(collage.dataUrl, 'JPEG', margin, y, usableWidth, collage.heightMm);

    const padX = 5;
    const stripY = y + collage.heightMm - 13.2;
    const colW = (usableWidth - padX * 2) / kpiCards.length;

    kpiCards.forEach((card, i) => {
      const cx = margin + padX + i * colW;

      if (i > 0) {
        doc.setDrawColor(255, 255, 255);
        doc.setLineWidth(0.2);
        doc.line(cx - 1.8, stripY + 0.8, cx - 1.8, stripY + 9.6);
      }

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(6.5);
      doc.setTextColor(214, 211, 209);
      doc.text(card.label, cx + 1, stripY + 3.2);

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9.2);
      const valColor = card.overlayAccent || ([255, 255, 255] as PdfRgb);
      doc.setTextColor(valColor[0], valColor[1], valColor[2]);
      const fitVal = doc.splitTextToSize(card.value, colW - 4)[0] || card.value;
      doc.text(fitVal, cx + 1, stripY + 8.8);
    });

    y += collage.heightMm + 6.5;
  } else {
    const cardGap = 3;
    const cardW = (usableWidth - cardGap * (kpiCards.length - 1)) / kpiCards.length;
    const cardH = 12.5;

    kpiCards.forEach((card, i) => {
      const cx = margin + i * (cardW + cardGap);
      doc.setFillColor(250, 250, 249);
      doc.setDrawColor(231, 229, 228);
      doc.setLineWidth(0.28);
      doc.roundedRect(cx, y, cardW, cardH, 2, 2, 'FD');

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(6.5);
      doc.setTextColor(120, 113, 108);
      doc.text(card.label, cx + 3, y + 4.3);

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.8);
      const valColor = card.accent || ([28, 25, 23] as PdfRgb);
      doc.setTextColor(valColor[0], valColor[1], valColor[2]);
      const fitVal = doc.splitTextToSize(card.value, cardW - 6)[0] || card.value;
      doc.text(fitVal, cx + 3, y + 9.8);
    });

    y += cardH + 6.5;
  }

  // Separar bloques
  const batchCookItems = payload.items.filter((i) => i.group === 'batch_cook');
  const discreteItems = payload.items.filter((i) => i.group === 'discrete');
  const freshServeItems = payload.items.filter((i) => i.group === 'fresh_serve');

  // 4. BLOQUE 1: COCINAR EN LOTE (BATCH COOKING)
  if (batchCookItems.length > 0) {
    drawSectionHeader(
      `1. Cocinar en lote (${batchCookItems.length})`,
      `Para ${batchUnitLabel}`,
      'primary'
    );

    const contentW = usableWidth - 9 - 34;

    for (const item of batchCookItems) {
      const cleanName = sanitizePdfText(item.name);
      const tuppers = Math.max(1, item.totalTuppers || (payload.isWeeklyBatch ? 1 : days));
      const perTupperPlanG = Math.round(item.totalPlanGrams / tuppers);
      const allocs = item.allocations || [];
      const showAllocs = allocs.length > 1 || (payload.isWeeklyBatch && allocs.length > 0);

      let mainLine = '';
      if (item.planState === 'raw') {
        mainLine = `Pesa en CRUDO: ${Math.round(item.totalPlanGrams)} g`;
        if (item.estimatedCookedTotalG) {
          mainLine += ` (~${Math.round(item.estimatedCookedTotalG)} g cocido${!showAllocs ? ` · ${Math.round(item.estimatedCookedPerTupperG || 0)} g/tupper` : ''})`;
        }
      } else if (item.planState === 'cooked') {
        mainLine = `Total cocido del plan: ${Math.round(item.totalPlanGrams)} g${!showAllocs ? ` (${perTupperPlanG} g/tupper x ${tuppers})` : ` (${tuppers} tuppers)`}`;
        if (item.estimatedRawTotalG) {
          mainLine += ` · Compra/pesa ~${Math.round(item.estimatedRawTotalG)} g en crudo`;
        }
      } else {
        mainLine = `Total a cocinar: ${Math.round(item.totalPlanGrams)} g${!showAllocs ? ` (${perTupperPlanG} g/tupper x ${tuppers})` : ` (${tuppers} tuppers)`}`;
      }

      const hasRealWeight = Boolean(item.actualCookedTotalG && item.actualPerTupperG);
      const realLine = hasRealWeight
        ? showAllocs
          ? `Peso real cocido: ${Math.round(item.actualCookedTotalG!)} g (repartido proporcionalmente por receta abajo)`
          : `Peso real cocido: ${Math.round(item.actualCookedTotalG!)} g -> Sirve ${Math.round(item.actualPerTupperG!)} g por tupper`
        : '';
      const tipLine = sanitizePdfText(item.tip);

      const allocLines: string[] = showAllocs
        ? allocs.map((al) => {
            const mealPart = al.mealType ? ` (${sanitizePdfText(al.mealType)})` : '';
            const realPart = al.actualPerTupperG ? ` -> Real: ${Math.round(al.actualPerTupperG)} g/tupper` : '';
            return `- ${sanitizePdfText(al.recipeName)}${mealPart}: ${al.totalTuppers} ${al.totalTuppers === 1 ? 'tupper' : 'tuppers'} x ${Math.round(al.gramsPerTupper)} g (${Math.round(al.totalGrams)} g)${realPart}`;
          })
        : [];

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.8);
      const nameLines = doc.splitTextToSize(cleanName, contentW);

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.8);
      const detailLines = doc.splitTextToSize(mainLine, usableWidth - 10);
      const tipLines = tipLine ? doc.splitTextToSize(tipLine, usableWidth - 10) : [];
      const wrappedAllocs = allocLines.map((l) => doc.splitTextToSize(l, usableWidth - 13));
      const allocLineCount = wrappedAllocs.reduce((acc, lines) => acc + lines.length, 0);

      const rowH =
        nameLines.length * 4 +
        detailLines.length * 3.7 +
        (hasRealWeight ? 5.2 : 0) +
        (allocLineCount > 0 ? allocLineCount * 3.5 + 2.5 : 0) +
        (tipLines.length > 0 ? tipLines.length * 3.4 : 0) +
        3.5;

      ensureSpace(rowH);

      drawCheckbox(doc, margin + 1.5, y, !!item.checked, primaryRgb);

      // Nombre
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.8);
      doc.setTextColor(17, 24, 39);
      doc.text(nameLines, margin + 7.5, y);

      // Badge derecho con gramos totales del plan
      const rightLabel = `${Math.round(item.totalPlanGrams)} g total`;
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.2);
      doc.setTextColor(darkPrimary[0], darkPrimary[1], darkPrimary[2]);
      doc.text(rightLabel, margin + usableWidth - 2, y, { align: 'right' });

      let subY = y + nameLines.length * 4;

      // Instrucción de pesado/cocción
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.8);
      doc.setTextColor(68, 64, 60);
      doc.text(detailLines, margin + 7.5, subY);
      subY += detailLines.length * 3.7;

      // Peso real cocido (si el usuario lo ingresó en el divisor)
      if (hasRealWeight) {
        doc.setFillColor(236, 253, 245);
        doc.setDrawColor(167, 243, 208);
        doc.setLineWidth(0.25);
        doc.roundedRect(margin + 7.5, subY - 2.7, usableWidth - 9.5, 4.6, 1, 1, 'FD');

        doc.setFont('helvetica', 'bold');
        doc.setFontSize(7.5);
        doc.setTextColor(6, 95, 70);
        doc.text(realLine, margin + 9.5, subY + 0.5);
        subY += 5.2;
      }

      // Desglose por receta / comida
      if (wrappedAllocs.length > 0) {
        subY += 0.6;
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(7.3);
        doc.setTextColor(55, 65, 81);
        for (const aLines of wrappedAllocs) {
          doc.text(aLines, margin + 9.5, subY);
          subY += aLines.length * 3.5;
        }
        subY += 1.2;
      }

      // Tip culinario
      if (tipLines.length > 0) {
        doc.setFont('helvetica', 'italic');
        doc.setFontSize(7.1);
        doc.setTextColor(120, 113, 108);
        doc.text(tipLines, margin + 7.5, subY);
        subY += tipLines.length * 3.4;
      }

      // Separador sutil
      doc.setDrawColor(243, 244, 246);
      doc.setLineWidth(0.22);
      doc.line(margin + 7.5, subY + 0.8, margin + usableWidth, subY + 0.8);

      y = subY + 3.6;
    }

    y += 2.5;
  }

  // 5. BLOQUE 2: UNIDADES Y PORCIONES
  if (discreteItems.length > 0) {
    drawSectionHeader(
      `2. Unidades y porciones (${discreteItems.length})`,
      'Por día y total',
      'primary'
    );

    const maxNameW = usableWidth - 10 - 34;

    for (const item of discreteItems) {
      const cleanName = sanitizePdfText(item.name);
      const unitStr = sanitizePdfText(item.unit || 'ud');
      const rightQty = `${formatQty(item.totalQty)} ${unitStr}`;
      const allocs = item.allocations || [];
      const showAllocs = allocs.length > 1 || (payload.isWeeklyBatch && allocs.length > 0);
      const tuppers = Math.max(1, item.totalTuppers || 1);
      const subText = showAllocs
        ? `Distribuido en ${tuppers} ${tuppers === 1 ? 'comida' : 'comidas'}`
        : `${formatQty(item.totalQty / tuppers)} ${unitStr} por tupper (${Math.round(item.totalPlanGrams / tuppers)} g)`;

      const allocLines = showAllocs
        ? allocs.map((al) => {
            const mealPart = al.mealType ? ` (${sanitizePdfText(al.mealType)})` : '';
            return `- ${sanitizePdfText(al.recipeName)}${mealPart}: ${al.totalTuppers} x ${formatQty(al.qtyPerTupper)} ${unitStr} (${formatQty(al.totalQty)} ${unitStr})`;
          })
        : [];

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.6);
      const nameLines = doc.splitTextToSize(cleanName, maxNameW);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.3);
      const wrappedAllocs = allocLines.map((l) => doc.splitTextToSize(l, usableWidth - 13));
      const allocLineCount = wrappedAllocs.reduce((acc, lines) => acc + lines.length, 0);
      const rowH = nameLines.length * 4 + 5.2 + (allocLineCount > 0 ? allocLineCount * 3.4 + 1.5 : 0);

      ensureSpace(rowH);

      drawCheckbox(doc, margin + 1.5, y, !!item.checked, primaryRgb);

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.6);
      doc.setTextColor(17, 24, 39);
      doc.text(nameLines, margin + 7.5, y);

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.2);
      doc.setTextColor(55, 65, 81);
      doc.text(rightQty, margin + usableWidth - 2, y, { align: 'right' });

      let subY = y + nameLines.length * 4;
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.5);
      doc.setTextColor(107, 114, 128);
      doc.text(subText, margin + 7.5, subY);

      if (wrappedAllocs.length > 0) {
        subY += 3.6;
        doc.setFontSize(7.2);
        doc.setTextColor(55, 65, 81);
        for (const aLines of wrappedAllocs) {
          doc.text(aLines, margin + 9.5, subY);
          subY += aLines.length * 3.4;
        }
      }

      doc.setDrawColor(243, 244, 246);
      doc.setLineWidth(0.2);
      doc.line(margin + 7.5, subY + 2, margin + usableWidth, subY + 2);

      y = subY + 4.8;
    }

    y += 2.5;
  }

  // 6. BLOQUE 3: AGREGAR FRESCO AL SERVIR
  if (freshServeItems.length > 0) {
    drawSectionHeader(
      `3. Agregar fresco al servir (${freshServeItems.length})`,
      'No cocinar en lote',
      'secondary'
    );

    const maxNameW = usableWidth - 10 - 34;

    for (const item of freshServeItems) {
      const cleanName = sanitizePdfText(item.name);
      const rightQty = `Total: ${Math.round(item.totalPlanGrams)} g`;
      const allocs = item.allocations || [];
      const showAllocs = allocs.length > 1 || (payload.isWeeklyBatch && allocs.length > 0);
      const tuppers = Math.max(1, item.totalTuppers || 1);
      const subText = showAllocs
        ? `Agregar fresco al servir (${tuppers} ${tuppers === 1 ? 'comida' : 'comidas'})`
        : `Agrega ${Math.round(item.totalPlanGrams / tuppers)} g frescos al servir cada tupper`;

      const allocLines = showAllocs
        ? allocs.map((al) => {
            const mealPart = al.mealType ? ` (${sanitizePdfText(al.mealType)})` : '';
            return `- ${sanitizePdfText(al.recipeName)}${mealPart}: ${al.totalTuppers} x ${Math.round(al.gramsPerTupper)} g (${Math.round(al.totalGrams)} g)`;
          })
        : [];

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.6);
      const nameLines = doc.splitTextToSize(cleanName, maxNameW);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.3);
      const wrappedAllocs = allocLines.map((l) => doc.splitTextToSize(l, usableWidth - 13));
      const allocLineCount = wrappedAllocs.reduce((acc, lines) => acc + lines.length, 0);
      const rowH = nameLines.length * 4 + 5.2 + (allocLineCount > 0 ? allocLineCount * 3.4 + 1.5 : 0);

      ensureSpace(rowH);

      drawCheckbox(doc, margin + 1.5, y, !!item.checked, secondaryRgb);

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.6);
      doc.setTextColor(17, 24, 39);
      doc.text(nameLines, margin + 7.5, y);

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.2);
      doc.setTextColor(darkSecondary[0], darkSecondary[1], darkSecondary[2]);
      doc.text(rightQty, margin + usableWidth - 2, y, { align: 'right' });

      let subY = y + nameLines.length * 4;
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.5);
      doc.setTextColor(6, 95, 70);
      doc.text(subText, margin + 7.5, subY);

      if (wrappedAllocs.length > 0) {
        subY += 3.6;
        doc.setFontSize(7.2);
        doc.setTextColor(55, 65, 81);
        for (const aLines of wrappedAllocs) {
          doc.text(aLines, margin + 9.5, subY);
          subY += aLines.length * 3.4;
        }
      }

      doc.setDrawColor(243, 244, 246);
      doc.setLineWidth(0.2);
      doc.line(margin + 7.5, subY + 2, margin + usableWidth, subY + 2);

      y = subY + 4.8;
    }

    y += 3;
  }

  // 7. GUÍA DE PREPARACIÓN Y CONSERVACIÓN
  const guideSteps: string[] = [
    '1. Pesa y cocina juntos todos los ingredientes del bloque "Cocinar en lote".',
    `2. Al terminar, pesa la olla o bandeja ya cocida en tu balanza y divide ese peso entre ${payload.isWeeklyBatch ? 'tus tuppers de la semana' : `${days} tuppers`} para lograr porciones idénticas.`,
    '3. Deja enfriar la comida a temperatura ambiente antes de tapar los recipientes herméticos para evitar condensación y conservar mejor la textura.',
    days >= 5 || payload.isWeeklyBatch
      ? '4. Conservación (5+ días): guarda los primeros 3-4 tuppers en nevera y congela los restantes (pásalos a la nevera la noche anterior).'
      : '4. Conservación: mantén los tuppers herméticos en refrigeración (duran frescos hasta 4 días).',
  ];
  if (freshServeItems.length > 0) {
    guideSteps.push('5. Agrega los ingredientes del bloque "Agregar fresco al servir" justo antes de comer cada tupper.');
  }

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.8);
  const wrappedGuide = guideSteps.map((s) => doc.splitTextToSize(s, usableWidth - 9));
  const guideTotalLines = wrappedGuide.reduce((acc, lines) => acc + lines.length, 0);
  const guideBoxH = 8.5 + guideTotalLines * 3.8 + guideSteps.length * 1.2;

  ensureSpace(guideBoxH + 4);

  doc.setFillColor(250, 250, 249);
  doc.setDrawColor(231, 229, 228);
  doc.setLineWidth(0.3);
  doc.roundedRect(margin, y, usableWidth, guideBoxH, 2.5, 2.5, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(darkPrimary[0], darkPrimary[1], darkPrimary[2]);
  doc.text('GUÍA DE PREPARACIÓN Y CONSERVACIÓN', margin + 4, y + 5.2);

  let gy = y + 9.5;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.8);
  doc.setTextColor(68, 64, 60);
  for (const lines of wrappedGuide) {
    doc.text(lines, margin + 4, gy);
    gy += lines.length * 3.8 + 1.2;
  }

  y += guideBoxH + 5;

  // 8. PASOS DE PREPARACIÓN DE LA RECETA (SI EXISTEN)
  const cleanSteps = (payload.instructions || []).map((s) => sanitizePdfText(s)).filter(Boolean);
  if (cleanSteps.length > 0) {
    drawSectionHeader(`Pasos de preparación (${cleanSteps.length})`, 'Receta', 'primary');

    cleanSteps.forEach((step, idx) => {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8);
      const stepLines = doc.splitTextToSize(step, usableWidth - 11);
      const stepH = Math.max(6, stepLines.length * 3.9 + 2);

      ensureSpace(stepH);

      // Círculo numerado
      doc.setFillColor(primaryRgb[0], primaryRgb[1], primaryRgb[2]);
      doc.circle(margin + 3.2, y - 0.8, 2.4, 'F');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7);
      doc.setTextColor(255, 255, 255);
      doc.text(String(idx + 1), margin + 3.2, y + 0.1, { align: 'center' });

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8);
      doc.setTextColor(41, 37, 36);
      doc.text(stepLines, margin + 8.2, y);

      y += stepH;
    });
  }

  // PIE DE PÁGINA CON BRANDING DEL KIN + AWAKIN INTAKE
  const pageCount = doc.getNumberOfPages();
  const footerParts = [kinName || 'Awakin Protocol'];
  if (coachLabel) footerParts.push(coachLabel);
  footerParts.push('Awakin Intake · Meal Prep');
  const footerBrand = footerParts.join(' · ');

  for (let i = 1; i <= pageCount; i++) {
    doc.setPage(i);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.3);
    doc.setTextColor(156, 163, 175);
    doc.text(`Página ${i} de ${pageCount} · ${footerBrand}`, pageWidth / 2, pageHeight - 7, {
      align: 'center',
    });
  }

  return doc;
}
