import { jsPDF } from 'jspdf';
import {
  WORKOUT_SET_TYPE_LABELS,
  WorkoutPlan,
  WorkoutRoutine,
  WorkoutRoutineExercise,
  WorkoutSetType,
} from '../../features/workout/models/workout.models';

export interface WorkoutPdfBranding {
  kinName?: string | null;
  kinLogoUrl?: string | null;
  awakinWorkoutIconUrl?: string | null;
  primaryColor?: string | null;
  secondaryColor?: string | null;
  athleteName?: string | null;
}

type Rgb = [number, number, number];

interface LoadedImg {
  dataUrl: string;
  aspectRatio: number;
}

const DAY_NAMES: Record<number, string> = {
  0: 'Sin día fijo · Extra',
  1: 'Lunes',
  2: 'Martes',
  3: 'Miércoles',
  4: 'Jueves',
  5: 'Viernes',
  6: 'Sábado',
  7: 'Domingo',
};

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

function formatRest(seconds?: number | null): string {
  const s = Number(seconds || 0);
  if (s <= 0) return 'Sin descanso';
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return rem > 0 ? `${m}m ${rem}s` : `${m} min`;
}

async function fetchImageBlobWithFallback(url: string): Promise<Blob | null> {
  try {
    const res = await fetch(url, { mode: 'cors', cache: 'no-store' });
    if (res.ok) return await res.blob();
  } catch {
    // Continuar con proxy CORS
  }

  if (/^https?:\/\//i.test(url)) {
    const proxyBases: string[] = [];
    if (typeof window !== 'undefined' && window.location.hostname === 'localhost') {
      proxyBases.push('http://localhost:8001/api/v1/public/media-proxy');
    }
    proxyBases.push('https://api-instructor.awakin.app/api/v1/public/media-proxy');

    for (const base of proxyBases) {
      try {
        const res = await fetch(`${base}?url=${encodeURIComponent(url)}`, { mode: 'cors' });
        if (res.ok) return await res.blob();
      } catch {
        // Intentar siguiente proxy
      }
    }
  }
  return null;
}

async function loadImageAsPngDataUrl(url?: string | null): Promise<LoadedImg | null> {
  if (!url) return null;
  try {
    const blob = await fetchImageBlobWithFallback(url);
    if (!blob) return null;
    const objUrl = URL.createObjectURL(blob);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('img load err'));
        el.src = objUrl;
      });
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
    } finally {
      URL.revokeObjectURL(objUrl);
    }
  } catch {
    return null;
  }
}

function isVideoMediaUrl(url: string): boolean {
  return /\.(mp4|webm|mov|m4v|ogg)(\?.*)?$/i.test(url);
}

function resolveExerciseMediaUrl(raw?: string | null): string {
  if (!raw) return '';
  if (raw.startsWith('data:') || raw.startsWith('/')) return raw;
  if (/^https?:\/\//i.test(raw)) {
    return raw.replace(
      /^(https:\/\/exercises\.awakin\.app)\/public\/(images|videos)\//i,
      '$1/$2/'
    );
  }
  let clean = raw.replace(/^\/+/, '');
  if (clean.startsWith('public/')) clean = clean.slice('public/'.length);
  return `https://exercises.awakin.app/${clean}`;
}

function getExerciseThumb(ex: WorkoutRoutineExercise): string {
  const anyEx = ex as any;
  const mediaList = Array.isArray(ex.media_urls) ? ex.media_urls : [];
  const firstImage = mediaList.find((u) => u && !isVideoMediaUrl(u));
  const raw =
    firstImage ||
    anyEx.image_url ||
    ex.apiDetail?.image ||
    anyEx.gif_url ||
    ex.apiDetail?.gif_url ||
    '';
  return resolveExerciseMediaUrl(raw);
}

function getExerciseName(ex: WorkoutRoutineExercise): string {
  return ex.exercise_name || ex.apiDetail?.name || 'Ejercicio';
}

function getExerciseMuscle(ex: WorkoutRoutineExercise): string {
  return ex.target_muscle || ex.apiDetail?.target || '';
}

export async function generateWorkoutPlanPdf(
  plan: WorkoutPlan,
  branding: WorkoutPdfBranding
): Promise<void> {
  const primary = hexToRgb(branding.primaryColor, [254, 151, 10]); // Awakin Sun fallback
  const secondary = hexToRgb(branding.secondaryColor, [16, 185, 129]);
  const primaryDark = darken(primary, 0.25);
  const primaryTint = mixWithWhite(primary, 0.9);
  const secondaryTint = mixWithWhite(secondary, 0.9);

  const kinName = (branding.kinName || 'AWAKIN TRAINING').trim();
  const workoutIconUrl = branding.awakinWorkoutIconUrl || '/icons/workout-active.png';

  // Precargar logos y miniaturas en paralelo
  const scheduled = [...(plan.plan_routines || [])]
    .filter((pr) => Boolean(pr.routine))
    .sort((a, b) => {
      const da = a.day_of_week === 0 ? 99 : a.day_of_week;
      const db = b.day_of_week === 0 ? 99 : b.day_of_week;
      return da - db || (a.sort_order ?? 1) - (b.sort_order ?? 1);
    });

  const thumbUrls = new Set<string>();
  for (const pr of scheduled) {
    for (const ex of pr.routine?.exercises || []) {
      const u = getExerciseThumb(ex);
      if (u) thumbUrls.add(u);
    }
  }

  const [kinLogo, workoutIcon, ...thumbEntries] = await Promise.all([
    loadImageAsPngDataUrl(branding.kinLogoUrl),
    loadImageAsPngDataUrl(workoutIconUrl),
    ...Array.from(thumbUrls).map(async (u) => [u, await loadImageAsPngDataUrl(u)] as const),
  ]);

  const thumbMap = new Map<string, LoadedImg>();
  for (const [u, img] of thumbEntries) {
    if (img) thumbMap.set(u, img);
  }

  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const margin = 12;
  const contentW = pageW - margin * 2;
  let y = 0;

  const drawHeaderBanner = () => {
    // Banda superior oscura con acento del color del team
    doc.setFillColor(18, 16, 15);
    doc.rect(0, 0, pageW, 34, 'F');
    doc.setFillColor(...primary);
    doc.rect(0, 34, pageW, 1.8, 'F');

    let leftX = margin;
    if (kinLogo) {
      const logoH = 14;
      const logoW = Math.min(28, logoH * kinLogo.aspectRatio);
      doc.addImage(kinLogo.dataUrl, 'PNG', leftX, 9.5, logoW, logoH);
      leftX += logoW + 4;
    }

    const headerMaxW = Math.max(70, pageW - margin - 22 - leftX);

    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(...primary);
    doc.text(kinName.toUpperCase(), leftX, 12.5);

    doc.setFontSize(15);
    doc.setTextColor(255, 255, 255);
    const titleLines = doc.splitTextToSize((plan.name || 'PLAN SEMANAL DE ENTRENAMIENTO').toUpperCase(), headerMaxW);
    doc.text(titleLines[0], leftX, 19.5);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(200, 196, 192);
    const metaParts: string[] = [];
    if (plan.start_date && plan.end_date) metaParts.push(`${plan.start_date} al ${plan.end_date}`);
    if (branding.athleteName) metaParts.push(`Atleta: ${branding.athleteName}`);
    doc.text(doc.splitTextToSize(metaParts.join('  ·  '), headerMaxW)[0] || '', leftX, 26);

    // Ícono Awakin Workout Active a la derecha
    if (workoutIcon) {
      const iconSize = 14;
      doc.setFillColor(32, 29, 27);
      doc.roundedRect(pageW - margin - iconSize - 2, 9, iconSize + 4, iconSize + 4, 3, 3, 'F');
      doc.addImage(workoutIcon.dataUrl, 'PNG', pageW - margin - iconSize, 11, iconSize, iconSize);
    }

    y = 42;
  };

  const ensureSpace = (needed: number) => {
    if (y + needed > pageH - 16) {
      doc.addPage();
      y = 14;
    }
  };

  drawHeaderBanner();

  if (plan.description) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(87, 83, 78);
    const descLines = doc.splitTextToSize(plan.description, contentW);
    doc.text(descLines, margin, y);
    y += descLines.length * 4 + 3;
  }

  // CRONOGRAMA SEMANAL (LUNES A DOMINGO)
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(28, 25, 23);
  doc.text('CRONOGRAMA SEMANAL', margin, y);
  y += 4;

  const byDay = new Map<number, WorkoutRoutine[]>();
  for (const pr of scheduled) {
    if (!pr.routine) continue;
    const arr = byDay.get(pr.day_of_week) || [];
    arr.push(pr.routine);
    byDay.set(pr.day_of_week, arr);
  }

  const colW = contentW / 7;
  const boxH = 22;
  for (let d = 1; d <= 7; d++) {
    const x = margin + (d - 1) * colW;
    const routines = byDay.get(d) || [];
    const hasWorkout = routines.length > 0;

    doc.setFillColor(...(hasWorkout ? primaryTint : [245, 245, 244] as Rgb));
    doc.setDrawColor(...(hasWorkout ? primary : [229, 229, 229] as Rgb));
    doc.roundedRect(x + 0.6, y, colW - 1.2, boxH, 2, 2, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7);
    doc.setTextColor(...(hasWorkout ? primaryDark : [120, 113, 108] as Rgb));
    doc.text((DAY_NAMES[d] || '').slice(0, 3).toUpperCase(), x + colW / 2, y + 4.8, { align: 'center' });

    doc.setFont('helvetica', hasWorkout ? 'bold' : 'normal');
    doc.setFontSize(6.8);
    doc.setTextColor(...(hasWorkout ? [28, 25, 23] as Rgb : [150, 145, 140] as Rgb));
    const label = hasWorkout ? routines.map((r) => r.name).join(' + ') : 'Descanso';
    const lines = doc.splitTextToSize(label, colW - 4).slice(0, 3);
    doc.text(lines, x + colW / 2, y + 9.8, { align: 'center' });
  }
  y += boxH + 8;

  // DETALLE POR DÍA CON RUTINA
  const dayOrderCounter = new Map<number, number>();
  for (const pr of scheduled) {
    const routine = pr.routine!;
    const exercises = [...(routine.exercises || [])].sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0));
    const totalSets = exercises.reduce((acc, ex) => acc + (ex.sets?.length || 0), 0);
    const dayLabel = DAY_NAMES[pr.day_of_week] || `Día ${pr.day_of_week}`;
    const dayTotal = (byDay.get(pr.day_of_week) || []).length;
    const orderNum = (dayOrderCounter.get(pr.day_of_week) || 0) + 1;
    dayOrderCounter.set(pr.day_of_week, orderNum);
    const orderTag = dayTotal > 1 ? ` (#${orderNum})` : '';

    ensureSpace(26);

    // Encabezado del día
    doc.setFillColor(...primary);
    doc.roundedRect(margin, y, contentW, 10, 2, 2, 'F');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(255, 255, 255);
    doc.text(`${dayLabel.toUpperCase()}${orderTag}  ·  ${routine.name}`, margin + 3.5, y + 6.5);

    doc.setFontSize(8);
    const metaRight = `${exercises.length} ej. · ${totalSets} series${routine.estimated_minutes ? ` · ~${routine.estimated_minutes} min` : ''}`;
    doc.text(metaRight, pageW - margin - 3.5, y + 6.5, { align: 'right' });
    y += 12.5;

    if (routine.description) {
      doc.setFont('helvetica', 'italic');
      doc.setFontSize(7.8);
      doc.setTextColor(100, 95, 90);
      const rDesc = doc.splitTextToSize(routine.description, contentW - 2);
      ensureSpace(rDesc.length * 3.8 + 2);
      doc.text(rDesc, margin + 1, y);
      y += rDesc.length * 3.8 + 2.5;
    }

    const groupCounts = new Map<string, number>();
    for (const ex of exercises) {
      if (ex.group_id) groupCounts.set(ex.group_id, (groupCounts.get(ex.group_id) || 0) + 1);
    }
    const groupLetters = new Map<string, string>();
    const groupCounters = new Map<string, number>();
    let nextLetterCode = 65;

    for (let idx = 0; idx < exercises.length; idx++) {
      const ex = exercises[idx];
      const gid = ex.group_id || null;
      const gSize = gid ? (groupCounts.get(gid) || 0) : 0;
      const isGrouped = !!gid && gSize >= 2;
      let itemCode = '';
      let isFirstInGroup = false;
      let groupTitle = '';
      if (isGrouped && gid) {
        if (!groupLetters.has(gid)) {
          groupLetters.set(gid, String.fromCharCode(nextLetterCode++));
          isFirstInGroup = true;
        }
        const letter = groupLetters.get(gid)!;
        const pos = (groupCounters.get(gid) || 0) + 1;
        groupCounters.set(gid, pos);
        itemCode = `${letter}${pos}`;
        const gKind = gSize === 2 ? 'BISERIE' : gSize === 3 ? 'TRISERIE' : 'CIRCUITO';
        groupTitle = `${gKind} ${letter}${ex.group_title ? ` · ${ex.group_title}` : ''}`;
      }

      const sets = [...(ex.sets || [])].sort((a, b) => a.set_number - b.set_number);
      const setsRows = Math.max(1, Math.ceil(sets.length / 3));
      const notesLines = ex.notes ? doc.splitTextToSize(`Nota: ${ex.notes}`, contentW - 26) : [];
      const cardH = Math.max(22, 13 + setsRows * 5.2 + notesLines.length * 3.6 + 2);

      if (isFirstInGroup) {
        ensureSpace(7 + cardH + 3);
        doc.setFillColor(...primaryTint);
        doc.roundedRect(margin, y, contentW, 5.8, 1.5, 1.5, 'F');
        doc.setFillColor(...primary);
        doc.roundedRect(margin, y, 2.2, 5.8, 1, 1, 'F');
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(7.4);
        doc.setTextColor(...primaryDark);
        doc.text(groupTitle.toUpperCase(), margin + 4.5, y + 4);
        if (ex.group_rest_seconds) {
          doc.setFontSize(6.8);
          doc.text(`Descanso ronda: ${formatRest(ex.group_rest_seconds)}`, pageW - margin - 3, y + 4, { align: 'right' });
        }
        y += 6.8;
      } else {
        ensureSpace(cardH + 3);
      }

      // Card del ejercicio
      doc.setFillColor(255, 255, 255);
      doc.setDrawColor(231, 229, 228);
      doc.roundedRect(margin, y, contentW, cardH, 2.5, 2.5, 'FD');
      if (isGrouped) {
        doc.setFillColor(...primary);
        doc.roundedRect(margin, y, 1.6, cardH, 0.8, 0.8, 'F');
      }

      // Miniatura
      const thumbSize = 17;
      const thumbX = margin + (isGrouped ? 3.2 : 2.5);
      const thumbY = y + 2.5;
      const thumbUrl = getExerciseThumb(ex);
      const loadedThumb = thumbUrl ? thumbMap.get(thumbUrl) : undefined;
      if (loadedThumb) {
        doc.addImage(loadedThumb.dataUrl, 'PNG', thumbX, thumbY, thumbSize, thumbSize);
      } else {
        doc.setFillColor(...secondaryTint);
        doc.roundedRect(thumbX, thumbY, thumbSize, thumbSize, 2, 2, 'F');
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(9);
        doc.setTextColor(...secondary);
        doc.text(isGrouped ? itemCode : `${idx + 1}`, thumbX + thumbSize / 2, thumbY + 10.5, { align: 'center' });
      }

      const textX = thumbX + thumbSize + 3.5;
      const textMaxW = contentW - thumbSize - 10;

      // Nombre + Rest badge
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9);
      doc.setTextColor(28, 25, 23);
      const prefix = isGrouped ? `[${itemCode}] ` : `${idx + 1}. `;
      const nameStr = `${prefix}${getExerciseName(ex)}`;
      doc.text(doc.splitTextToSize(nameStr, textMaxW - 28)[0], textX, y + 6);

      // Badge Descanso a la derecha
      const restText = `Descanso: ${formatRest(ex.rest_seconds)}`;
      const restW = Math.max(25, doc.getTextWidth(restText) + 5);
      doc.setFillColor(...secondaryTint);
      doc.roundedRect(pageW - margin - restW - 2.5, y + 2.5, restW, 5.2, 1.5, 1.5, 'F');
      doc.setFontSize(6.8);
      doc.setTextColor(...darken(secondary, 0.25));
      doc.text(restText, pageW - margin - 2.5 - restW / 2, y + 6, { align: 'center' });

      // Subtítulo (músculo + equipo)
      const subParts: string[] = [];
      const muscle = getExerciseMuscle(ex);
      if (muscle) subParts.push(muscle);
      if (ex.equipment) subParts.push(ex.equipment);
      if (subParts.length > 0) {
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(7.2);
        doc.setTextColor(120, 113, 108);
        doc.text(subParts.join('  ·  '), textX, y + 10.2);
      }

      // Chips de Series y Reps (3 columnas)
      let sy = y + 12.8;
      const chipColW = (contentW - (textX - margin) - 3) / 3;
      sets.forEach((s, sIdx) => {
        const col = sIdx % 3;
        const row = Math.floor(sIdx / 3);
        const cx = textX + col * chipColW;
        const cy = sy + row * 5.2;

        const stInfo = WORKOUT_SET_TYPE_LABELS[(s.set_type as WorkoutSetType) || 'WORKING'] || WORKOUT_SET_TYPE_LABELS.WORKING;
        const weightTxt = s.target_weight ? ` · ${s.target_weight}${s.weight_unit || 'kg'}` : '';
        const chipLabel = `S${s.set_number} (${stInfo.short}): ${s.target_reps || '-'} reps${weightTxt}`;

        doc.setFillColor(245, 245, 244);
        doc.roundedRect(cx, cy, chipColW - 1.5, 4.4, 1, 1, 'F');
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(6.5);
        doc.setTextColor(41, 37, 36);
        doc.text(chipLabel, cx + 1.5, cy + 3.1);
      });

      if (notesLines.length > 0) {
        const ny = sy + setsRows * 5.2 + 1.5;
        doc.setFont('helvetica', 'italic');
        doc.setFontSize(6.8);
        doc.setTextColor(100, 95, 90);
        doc.text(notesLines, textX, ny);
      }

      y += cardH + 2.5;
    }

    y += 4;
  }

  // Pie de página en todas las páginas
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(140, 135, 130);
    doc.text(
      `Awakin Workout · ${kinName}`,
      margin,
      pageH - 7
    );
    doc.text(`Página ${p} de ${totalPages}`, pageW - margin, pageH - 7, { align: 'right' });
  }

  const slug = (plan.name || 'plan-semanal').toLowerCase().replace(/[^a-z0-9]+/g, '-');
  doc.save(`cronograma-entreno-${slug}.pdf`);
}
