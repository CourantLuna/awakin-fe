import { jsPDF } from 'jspdf';
import { fetchImageAsDataUrl, loadHtmlImage } from './image-data-url.helper';

export interface ClientSupplementPdfItem {
  name: string;
  category?: string | null;
  format?: string | null;
  dose: string;
  timing: string;
  frequency?: string | null;
  priority?: string | null;
  coach_notes?: string | null;
  precautions?: string | null;
}

export interface ClientSupplementPdfGuide {
  name: string;
  description?: string | null;
  goal_tag?: string | null;
  notes?: string | null;
  athleteName?: string | null;
  start_date?: string | null;
  end_date?: string | null;
  items: ClientSupplementPdfItem[];
}

export interface ClientSupplementPdfBranding {
  kinName?: string | null;
  kinLogoUrl?: string | null;
  coachName?: string | null;
  awakinIntakeIconUrl?: string | null;
  primaryColor?: string | null;
  secondaryColor?: string | null;
}

export const SUPPLEMENT_TIMING_ORDER = [
  'AYUNAS',
  'DESAYUNO',
  'ALMUERZO',
  'CENA',
  'PRE_ENTRENO',
  'INTRA_ENTRENO',
  'POST_ENTRENO',
  'CON_COMIDAS',
  'ANTES_DE_DORMIR',
  'CUALQUIER_HORA',
] as const;

export const SUPPLEMENT_TIMING_LABELS: Record<string, string> = {
  AYUNAS: 'En Ayunas',
  DESAYUNO: 'Desayuno',
  ALMUERZO: 'Almuerzo',
  CENA: 'Cena',
  PRE_ENTRENO: 'Pre-Entreno',
  INTRA_ENTRENO: 'Intra-Entreno',
  POST_ENTRENO: 'Post-Entreno',
  CON_COMIDAS: 'Con Comidas',
  ANTES_DE_DORMIR: 'Antes de Dormir',
  CUALQUIER_HORA: 'Cualquier Hora',
};

export const SUPPLEMENT_FREQUENCY_LABELS: Record<string, string> = {
  DIARIO: 'Diario',
  DIAS_ENTRENO: 'Días de entreno',
  DIAS_DESCANSO: 'Días de descanso',
  SEMANAL: 'Semanal',
};

type Rgb = [number, number, number];

interface LoadedImg {
  dataUrl: string;
  aspectRatio: number;
}

function hexToRgb(hex: string | null | undefined, fallback: Rgb): Rgb {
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

function mixWithWhite(rgb: Rgb, ratio: number): Rgb {
  return [
    Math.round(rgb[0] + (255 - rgb[0]) * ratio),
    Math.round(rgb[1] + (255 - rgb[1]) * ratio),
    Math.round(rgb[2] + (255 - rgb[2]) * ratio),
  ];
}

function darken(rgb: Rgb, ratio: number): Rgb {
  return [
    Math.round(rgb[0] * (1 - ratio)),
    Math.round(rgb[1] * (1 - ratio)),
    Math.round(rgb[2] * (1 - ratio)),
  ];
}

async function loadImageAsPngDataUrl(url?: string | null): Promise<LoadedImg | null> {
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

    const w = img.naturalWidth || 120;
    const h = img.naturalHeight || 120;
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
    return {
      dataUrl: canvas.toDataURL('image/png'),
      aspectRatio: w / h || 1,
    };
  } catch {
    return null;
  }
}

export async function exportClientSupplementGuidePdf(
  guide: ClientSupplementPdfGuide,
  branding?: ClientSupplementPdfBranding
): Promise<void> {
  const [kinLogo, intakeLogo] = await Promise.all([
    loadImageAsPngDataUrl(branding?.kinLogoUrl),
    loadImageAsPngDataUrl(branding?.awakinIntakeIconUrl || '/icons/intake-active.png'),
  ]);

  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const margin = 14;
  const contentW = pageW - margin * 2;
  const primary = hexToRgb(branding?.primaryColor, [245, 158, 11]);
  const secondary = hexToRgb(branding?.secondaryColor, darken(primary, 0.25));
  const softPrimary = mixWithWhite(primary, 0.88);
  const darkHeader = darken(primary, 0.78);
  const dark: Rgb = [28, 25, 23];
  const muted: Rgb = [120, 113, 108];

  // Header band con identidad del Kin + Coach + AWAKIN Intake Active
  doc.setFillColor(darkHeader[0], darkHeader[1], darkHeader[2]);
  doc.rect(0, 0, pageW, 44, 'F');
  doc.setFillColor(primary[0], primary[1], primary[2]);
  doc.rect(0, 44, pageW * 0.65, 2.2, 'F');
  doc.setFillColor(secondary[0], secondary[1], secondary[2]);
  doc.rect(pageW * 0.65, 44, pageW * 0.35, 2.2, 'F');

  let leftTextX = margin;
  if (kinLogo) {
    const boxSize = 14;
    doc.setFillColor(255, 255, 255);
    doc.roundedRect(margin, 7, boxSize, boxSize, 2.5, 2.5, 'F');
    const pad = 1.2;
    const avail = boxSize - pad * 2;
    const drawW = kinLogo.aspectRatio >= 1 ? avail : avail * kinLogo.aspectRatio;
    const drawH = kinLogo.aspectRatio >= 1 ? avail / kinLogo.aspectRatio : avail;
    doc.addImage(
      kinLogo.dataUrl,
      'PNG',
      margin + (boxSize - drawW) / 2,
      7 + (boxSize - drawH) / 2,
      drawW,
      drawH
    );
    leftTextX = margin + boxSize + 3.5;
  }

  if (intakeLogo) {
    const boxSize = 12;
    const rightX = pageW - margin - boxSize;
    doc.setFillColor(255, 255, 255);
    doc.roundedRect(rightX, 7.5, boxSize, boxSize, 2.5, 2.5, 'F');
    const pad = 1.4;
    const avail = boxSize - pad * 2;
    const drawW = intakeLogo.aspectRatio >= 1 ? avail : avail * intakeLogo.aspectRatio;
    const drawH = intakeLogo.aspectRatio >= 1 ? avail / intakeLogo.aspectRatio : avail;
    doc.addImage(
      intakeLogo.dataUrl,
      'PNG',
      rightX + (boxSize - drawW) / 2,
      7.5 + (boxSize - drawH) / 2,
      drawW,
      drawH
    );
  }

  doc.setTextColor(primary[0], primary[1], primary[2]);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.text(`${(branding?.kinName || 'AWAKIN').toUpperCase()}  •  GUÍA DE SUPLEMENTACIÓN`, leftTextX, 12);

  if (branding?.coachName) {
    doc.setTextColor(231, 229, 228);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.2);
    doc.text(`Coach: ${branding.coachName}`, leftTextX, 17.2);
  }

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.text(guide.name || 'Guía de Suplementación', margin, 29.5);

  doc.setTextColor(214, 211, 209);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.6);
  const subParts: string[] = [];
  if (guide.athleteName) subParts.push(`Atleta: ${guide.athleteName}`);
  if (guide.goal_tag) subParts.push(`Objetivo: ${guide.goal_tag}`);
  if (guide.start_date) {
    subParts.push(guide.end_date ? `Vigencia: ${guide.start_date} a ${guide.end_date}` : `Desde: ${guide.start_date}`);
  }
  doc.text(subParts.join('   |   ') || 'Protocolo personalizado', margin, 37.5);

  let y = 53;

  const ensureSpace = (needed: number) => {
    if (y + needed > pageH - 16) {
      doc.addPage();
      y = 16;
    }
  };

  if (guide.description || guide.notes) {
    const infoText = [guide.description, guide.notes ? `Indicaciones: ${guide.notes}` : '']
      .filter(Boolean)
      .join('\n');
    const lines = doc.splitTextToSize(infoText, contentW - 8);
    const boxH = lines.length * 4.6 + 7;
    ensureSpace(boxH + 4);
    doc.setFillColor(softPrimary[0], softPrimary[1], softPrimary[2]);
    doc.setDrawColor(primary[0], primary[1], primary[2]);
    doc.roundedRect(margin, y, contentW, boxH, 3, 3, 'FD');
    doc.setTextColor(41, 37, 36);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.8);
    doc.text(lines, margin + 4, y + 5.5);
    y += boxH + 6;
  }

  const groups = new Map<string, ClientSupplementPdfItem[]>();
  for (const item of guide.items || []) {
    const key = item.timing || 'CUALQUIER_HORA';
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(item);
  }

  const orderedTimings = [
    ...SUPPLEMENT_TIMING_ORDER.filter((t) => groups.has(t)),
    ...Array.from(groups.keys()).filter((t) => !(SUPPLEMENT_TIMING_ORDER as readonly string[]).includes(t)),
  ];

  for (const timing of orderedTimings) {
    const items = groups.get(timing) || [];
    if (!items.length) continue;

    ensureSpace(16);
    doc.setFillColor(primary[0], primary[1], primary[2]);
    doc.roundedRect(margin, y, contentW, 7.5, 2, 2, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.text(`${(SUPPLEMENT_TIMING_LABELS[timing] || timing).toUpperCase()}  (${items.length})`, margin + 3.5, y + 5.2);
    y += 10.5;

    for (const item of items) {
      const notesLines = item.coach_notes
        ? doc.splitTextToSize(`Coach: ${item.coach_notes}`, contentW - 10)
        : [];
      const precLines = item.precautions
        ? doc.splitTextToSize(`Nota: ${item.precautions}`, contentW - 10)
        : [];
      const cardH = 14 + notesLines.length * 4.1 + precLines.length * 4.1 + (notesLines.length || precLines.length ? 2 : 0);

      ensureSpace(cardH + 3);
      doc.setFillColor(255, 255, 255);
      doc.setDrawColor(231, 229, 228);
      doc.roundedRect(margin, y, contentW, cardH, 2.5, 2.5, 'FD');

      const isEssential = (item.priority || 'ESENCIAL') === 'ESENCIAL';
      doc.setFillColor(
        isEssential ? softPrimary[0] : 245,
        isEssential ? softPrimary[1] : 245,
        isEssential ? softPrimary[2] : 244
      );
      doc.roundedRect(pageW - margin - 24, y + 2.8, 21, 5, 1.5, 1.5, 'F');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(6.8);
      doc.setTextColor(
        isEssential ? secondary[0] : 120,
        isEssential ? secondary[1] : 113,
        isEssential ? secondary[2] : 108
      );
      doc.text(isEssential ? 'ESENCIAL' : 'OPCIONAL', pageW - margin - 13.5, y + 6.2, { align: 'center' });

      doc.setTextColor(dark[0], dark[1], dark[2]);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10);
      doc.text(item.name || 'Suplemento', margin + 4, y + 6.2);

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.4);
      doc.setTextColor(muted[0], muted[1], muted[2]);
      const meta = [
        `Dosis: ${item.dose || '1 porción'}`,
        item.frequency ? SUPPLEMENT_FREQUENCY_LABELS[item.frequency] || item.frequency : null,
        item.format ? item.format.toLowerCase() : null,
      ]
        .filter(Boolean)
        .join('  •  ');
      doc.text(meta, margin + 4, y + 11);

      let innerY = y + 15.2;
      if (notesLines.length) {
        doc.setTextColor(41, 37, 36);
        doc.setFontSize(8.2);
        doc.text(notesLines, margin + 4, innerY);
        innerY += notesLines.length * 4.1;
      }
      if (precLines.length) {
        doc.setTextColor(120, 113, 108);
        doc.setFontSize(7.8);
        doc.text(precLines, margin + 4, innerY);
      }

      y += cardH + 3;
    }

    y += 3;
  }

  const totalPages = doc.getNumberOfPages();
  for (let i = 1; i <= totalPages; i++) {
    doc.setPage(i);
    doc.setFontSize(7.5);
    doc.setTextColor(168, 162, 158);
    doc.text(
      `AWAKIN Intake  •  ${branding?.kinName || 'AWAKIN'}${branding?.coachName ? ' • Coach ' + branding.coachName : ''}  •  No sustituye consejo médico.`,
      margin,
      pageH - 7
    );
    doc.text(`Página ${i} / ${totalPages}`, pageW - margin, pageH - 7, { align: 'right' });
  }

  const safeName = (guide.name || 'guia_suplementos')
    .toLowerCase()
    .replace(/[^a-z0-9]+/gi, '_')
    .replace(/^_+|_+$/g, '');
  doc.save(`${safeName || 'guia_suplementos'}.pdf`);
}
