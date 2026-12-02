import { Injectable } from '@angular/core';
import { ProgressMetricRecord } from '../../../core/services/athlete.service';
import { WorkoutLog } from '../../workout/models/workout.models';

export interface ShareWorkoutStoryData {
  log: WorkoutLog;
  userName: string;
  userFullName?: string | null;
  userImageUrl: string | null;
  kinLogoUrl: string | null;
  kinName?: string | null;
  streakDays?: number;
}

export type ProgressPhotoView = 'all' | 'frontal' | 'lateral' | 'espalda';
export type ProgressAspectRatio = '9:16' | '3:4' | '4:5' | '1:1';
export type ProgressOverlayStyle = 'glass' | 'minimal' | 'pills' | 'editorial' | 'none';

export interface ProgressCellTransform {
  offsetX: number; // Ratio del ancho de la celda (-0.8 .. 0.8)
  offsetY: number; // Ratio del alto de la celda (-0.8 .. 0.8)
  scale: number;   // 0.8 .. 3.0
  flipX: boolean;
  flipY: boolean;
}

export interface ShareChartData {
  records: ProgressMetricRecord[];
  userName: string;
  userFullName?: string | null;
  userImageUrl: string | null;
  kinLogoUrl: string | null;
  kinName?: string | null;
  weightUnit: 'kg' | 'lb';
  includePhotos?: boolean;
  collageLayout?: 'cards' | 'fullbleed';
  photoView?: ProgressPhotoView;
  aspectRatio?: ProgressAspectRatio;
  overlayStyle?: ProgressOverlayStyle;
  cellTransforms?: Record<string, ProgressCellTransform>;
  tmbKcal?: number | null;
  omitMetricsBackdrop?: boolean;
  metricsBackdropXRatio?: number; // 0..1 (centro X relativo al ancho)
  metricsBackdropYRatio?: number; // 0..1 (top Y relativo al alto)
}

@Injectable({ providedIn: 'root' })
export class ChartImageExportService {
  private readonly WIDTH = 1080;
  private HEIGHT = 1920;
  private readonly FONT = 'Inter, system-ui, -apple-system, sans-serif';

  // Awakin Light Theme Palette
  private readonly BG_COLOR = '#FAFAF9';
  private readonly CARD_BG = '#FFFFFF';
  private readonly BORDER_COLOR = '#E7E5E4';
  private readonly TEXT_PRIMARY = '#1C1917';
  private readonly TEXT_SECONDARY = '#57534E';
  private readonly TEXT_MUTED = '#A8A29E';
  private readonly AWAKIN_SUN = '#FE970A';
  private readonly EMERALD = '#10B981';
  private readonly SKY = '#0EA5E9';
  private readonly PINK = '#EC4899';

  /**
   * Genera una imagen 9:16 (1080x1920) estilo Awakin Light con:
   * - Logo Awakin superpuesto con el logo del Kin (si pertenece a uno)
   * - Collage de 1 a 4 logs con sus 3 fotos (Frontal, Lateral, Espalda) o gráficos si includePhotos = false
   * - Comparación de medidas / logros (Inicio vs Actual)
   * - Avatar y nombre del usuario
   */
  private resolveCanvasHeight(aspectRatio?: ProgressAspectRatio): number {
    switch (aspectRatio) {
      case '1:1':
        return 1080;
      case '4:5':
        return 1350;
      case '3:4':
        return 1440;
      case '9:16':
      default:
        return 1920;
    }
  }

  async generateShareImage(data: ShareChartData): Promise<string> {
    this.HEIGHT = this.resolveCanvasHeight(data.aspectRatio);
    const canvas = document.createElement('canvas');
    canvas.width = this.WIDTH;
    canvas.height = this.HEIGHT;
    const ctx = canvas.getContext('2d');

    if (!ctx) {
      throw new Error('No se pudo crear el contexto del canvas');
    }

    // Orden cronológico (antiguo -> nuevo) para que ANTES esté arriba y AHORA abajo
    const sortedRecords = [...data.records].sort(
      (a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime()
    );

    // 1. Fondo Awakin Light con sutil glow cálido Awakin Sun
    ctx.fillStyle = this.BG_COLOR;
    ctx.fillRect(0, 0, this.WIDTH, this.HEIGHT);

    const sunGlow = ctx.createRadialGradient(this.WIDTH / 2, 0, 40, this.WIDTH / 2, 0, 750);
    sunGlow.addColorStop(0, 'rgba(254, 151, 10, 0.14)');
    sunGlow.addColorStop(0.6, 'rgba(254, 151, 10, 0.04)');
    sunGlow.addColorStop(1, 'rgba(254, 151, 10, 0)');
    ctx.fillStyle = sunGlow;
    ctx.fillRect(0, 0, this.WIDTH, 760);

    // Cargar logos en paralelo
    const [awakinLogo, kinLogo, userAvatar] = await Promise.all([
      this.safeLoadImage('/icons/awakin-isotipo.png'),
      data.kinLogoUrl ? this.safeLoadImage(data.kinLogoUrl) : Promise.resolve(null),
      data.userImageUrl ? this.safeLoadImage(data.userImageUrl) : Promise.resolve(null)
    ]);

    // Si es collage full-bleed (estilo IG Layout sin espacios entre fotos)
    if (data.includePhotos && data.collageLayout === 'fullbleed') {
      await this.renderFullBleedCollage(ctx, sortedRecords, awakinLogo, kinLogo, userAvatar, data);
      return canvas.toDataURL('image/png', 0.95);
    }

    // 2. Header (Awakin Logo + Kin Logo superpuesto + Título)
    const headerBottomY = this.drawHeader(ctx, awakinLogo, kinLogo, data.kinName);

    // Definir área útil entre header y bloque inferior (medidas + footer)
    const footerHeight = 140;
    const metricsCardHeight = 250;
    const bottomReserved = footerHeight + metricsCardHeight + 50;
    const contentTopY = headerBottomY + 24;
    const contentAvailableHeight = this.HEIGHT - bottomReserved - contentTopY;

    // 3. Cuerpo principal: Collage de Fotos o Gráficos
    if (data.includePhotos) {
      await this.drawPhotoCollage(ctx, sortedRecords, contentTopY, contentAvailableHeight, data.photoView || 'all');
    } else {
      this.drawChartsView(ctx, sortedRecords, contentTopY, contentAvailableHeight, data.weightUnit);
    }

    // 4. Card de Comparación de Medidas / Logros
    const metricsY = this.HEIGHT - footerHeight - metricsCardHeight - 24;
    this.drawMetricsComparisonCard(ctx, sortedRecords, 54, metricsY, this.WIDTH - 108, metricsCardHeight, data.weightUnit, data.tmbKcal);

    // 5. Footer con Avatar + Nombre + Marca
    this.drawFooter(ctx, userAvatar, data.userName, data.userFullName);

    return canvas.toDataURL('image/png', 0.95);
  }

  /**
   * Genera una historia 9:16 (1080x1920) estilo culto/tribu Awakin para compartir entrenamientos
   */
  async generateWorkoutStoryImage(data: ShareWorkoutStoryData): Promise<string> {
    const canvas = document.createElement('canvas');
    canvas.width = this.WIDTH;
    canvas.height = this.HEIGHT;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('No se pudo crear el contexto del canvas');
    }

    const { log } = data;
    const [awakinLogo, kinLogo, userAvatar, workoutPhoto] = await Promise.all([
      this.safeLoadImage('/icons/awakin-isotipo.png'),
      data.kinLogoUrl ? this.safeLoadImage(data.kinLogoUrl) : Promise.resolve(null),
      data.userImageUrl ? this.safeLoadImage(data.userImageUrl) : Promise.resolve(null),
      log.photo_url ? this.safeLoadImage(log.photo_url) : Promise.resolve(null)
    ]);

    // 1. Fondo: Foto del entrenamiento full-bleed o lienzo oscuro ritual Awakin
    ctx.fillStyle = '#0C0A09';
    ctx.fillRect(0, 0, this.WIDTH, this.HEIGHT);

    if (workoutPhoto) {
      this.drawImageCover(ctx, workoutPhoto, 0, 0, this.WIDTH, this.HEIGHT);
      const grad = ctx.createLinearGradient(0, 0, 0, this.HEIGHT);
      grad.addColorStop(0, 'rgba(12, 10, 9, 0.82)');
      grad.addColorStop(0.32, 'rgba(12, 10, 9, 0.35)');
      grad.addColorStop(0.62, 'rgba(12, 10, 9, 0.72)');
      grad.addColorStop(1, 'rgba(12, 10, 9, 0.96)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, this.WIDTH, this.HEIGHT);
    } else {
      const aura = ctx.createRadialGradient(this.WIDTH / 2, this.HEIGHT * 0.28, 40, this.WIDTH / 2, this.HEIGHT * 0.28, 720);
      aura.addColorStop(0, 'rgba(254, 151, 10, 0.26)');
      aura.addColorStop(0.55, 'rgba(254, 151, 10, 0.06)');
      aura.addColorStop(1, 'rgba(12, 10, 9, 0)');
      ctx.fillStyle = aura;
      ctx.fillRect(0, 0, this.WIDTH, this.HEIGHT);
    }

    // 2. Cabecera de Tribu / Pertenencia (Awakin + Kin)
    const padX = 64;
    const topY = 82;
    const logoSize = 86;

    if (awakinLogo) {
      this.drawImageContain(ctx, awakinLogo, padX, topY, logoSize, logoSize);
    }
    if (kinLogo) {
      const badgeSize = 54;
      this.drawImageContain(ctx, kinLogo, padX + logoSize - 22, topY + logoSize - 24, badgeSize, badgeSize);
    }

    const headerTextX = padX + logoSize + (kinLogo ? 44 : 26);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';

    const tribeTag = kinLogo && data.kinName
      ? `TRIBU ${data.kinName.toUpperCase()}  ×  AWAKIN`
      : 'AWAKIN  •  EL RITUAL DIARIO';
    ctx.fillStyle = this.AWAKIN_SUN;
    ctx.font = `900 22px ${this.FONT}`;
    ctx.fillText(tribeTag, headerTextX, topY + 34);

    ctx.fillStyle = '#FFFFFF';
    ctx.font = `900 32px ${this.FONT}`;
    ctx.fillText('NO ES SUERTE. ES DISCIPLINA.', headerTextX, topY + 76);

    // Pill de Racha / Fecha
    const dateLabel = this.formatDateSpanish(log.workout_date).toUpperCase();
    const metaText = data.streakDays && data.streakDays > 0
      ? `🔥 RACHA ${data.streakDays}D   •   ${dateLabel}`
      : `⚡ RITUAL COMPLETADO   •   ${dateLabel}`;
    ctx.font = `800 20px ${this.FONT}`;
    const metaW = ctx.measureText(metaText).width + 44;
    const metaY = topY + logoSize + 28;
    this.roundRect(ctx, padX, metaY, metaW, 42, 21);
    ctx.fillStyle = 'rgba(254, 151, 10, 0.18)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(254, 151, 10, 0.55)';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.fillStyle = '#FDBA74';
    ctx.textBaseline = 'middle';
    ctx.fillText(metaText, padX + 22, metaY + 22);

    // 3. Bloque inferior: Nombre de rutina + Tarjeta Glass de KPIs + Músculos
    const footerH = 150;
    const cardW = this.WIDTH - padX * 2;
    const muscles = Object.entries(log.sets_by_muscle || {}).slice(0, 4);
    const exercises = (log.exercises || []).slice(0, 4);

    const cardH = 210 + (muscles.length > 0 ? 64 : 0) + (exercises.length > 0 ? exercises.length * 40 + 44 : 0);
    const cardY = this.HEIGHT - footerH - cardH - 36;

    // Título de la rutina encima de la tarjeta
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    if (log.location) {
      ctx.fillStyle = 'rgba(255,255,255,0.75)';
      ctx.font = `700 22px ${this.FONT}`;
      ctx.fillText(`📍 ${log.location.toUpperCase()}`, padX, cardY - 82);
    }

    ctx.fillStyle = '#FFFFFF';
    ctx.font = `italic 900 46px ${this.FONT}`;
    const routineTitle = log.routine_name.toUpperCase();
    ctx.fillText(
      routineTitle.length > 30 ? routineTitle.slice(0, 29) + '…' : routineTitle,
      padX,
      cardY - 30
    );

    // Tarjeta Glass oscura con borde Awakin Sun
    ctx.save();
    this.roundRect(ctx, padX, cardY, cardW, cardH, 36);
    ctx.fillStyle = 'rgba(20, 18, 17, 0.78)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(254, 151, 10, 0.45)';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.restore();

    // 3 KPIs principales
    const kpiColW = cardW / 3;
    const kpiY = cardY + 56;
    const kpis = [
      { label: 'VOLUMEN', value: `${Math.round(log.total_volume || 0).toLocaleString('en-US')} ${log.volume_unit || 'lb'}`, color: '#34D399' },
      { label: 'SERIES', value: `${log.total_sets || 0}`, color: this.AWAKIN_SUN },
      { label: 'DURACIÓN', value: `${log.duration_minutes || 0} min`, color: '#FFFFFF' }
    ];

    kpis.forEach((kpi, idx) => {
      const cx = padX + kpiColW * idx + kpiColW / 2;
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(214, 211, 209, 0.72)';
      ctx.font = `800 18px ${this.FONT}`;
      ctx.fillText(kpi.label, cx, kpiY);

      ctx.fillStyle = kpi.color;
      ctx.font = `900 44px ${this.FONT}`;
      ctx.fillText(kpi.value, cx, kpiY + 58);

      if (idx > 0) {
        ctx.strokeStyle = 'rgba(255,255,255,0.12)';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(padX + kpiColW * idx, cardY + 34);
        ctx.lineTo(padX + kpiColW * idx, cardY + 148);
        ctx.stroke();
      }
    });

    let innerY = cardY + 174;

    // Pills de músculos
    if (muscles.length > 0) {
      let pillX = padX + 36;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.font = `800 19px ${this.FONT}`;
      for (const [m, sets] of muscles) {
        const txt = `${m.toUpperCase()} • ${sets}S`;
        const pw = ctx.measureText(txt).width + 32;
        if (pillX + pw > padX + cardW - 36) break;
        this.roundRect(ctx, pillX, innerY, pw, 36, 18);
        ctx.fillStyle = 'rgba(255,255,255,0.1)';
        ctx.fill();
        ctx.fillStyle = '#F5F5F4';
        ctx.fillText(txt, pillX + 16, innerY + 19);
        pillX += pw + 12;
      }
      innerY += 62;
    }

    // Ejercicios destacados
    if (exercises.length > 0) {
      ctx.strokeStyle = 'rgba(255,255,255,0.1)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(padX + 36, innerY);
      ctx.lineTo(padX + cardW - 36, innerY);
      ctx.stroke();
      innerY += 32;

      ctx.textBaseline = 'alphabetic';
      for (let i = 0; i < exercises.length; i++) {
        const ex = exercises[i];
        const completed = (ex.sets || []).filter((s) => s.is_completed !== false).length;
        ctx.textAlign = 'left';
        ctx.fillStyle = this.AWAKIN_SUN;
        ctx.font = `900 22px ${this.FONT}`;
        ctx.fillText(`${i + 1}.`, padX + 36, innerY);

        ctx.fillStyle = '#F5F5F4';
        ctx.font = `700 22px ${this.FONT}`;
        const name = ex.exercise_name.length > 34 ? ex.exercise_name.slice(0, 33) + '…' : ex.exercise_name;
        ctx.fillText(name, padX + 68, innerY);

        ctx.textAlign = 'right';
        ctx.fillStyle = '#A8A29E';
        ctx.font = `800 20px ${this.FONT}`;
        ctx.fillText(`${completed} series`, padX + cardW - 36, innerY);
        innerY += 40;
      }
    }

    // 4. Footer con Avatar + @username + sello de pertenencia
    const footerCenterY = this.HEIGHT - 78;
    const avatarSize = 68;
    const avCenterX = padX + avatarSize / 2;

    ctx.save();
    ctx.beginPath();
    ctx.arc(avCenterX, footerCenterY, avatarSize / 2, 0, Math.PI * 2);
    ctx.clip();
    if (userAvatar) {
      this.drawImageCover(ctx, userAvatar, padX, footerCenterY - avatarSize / 2, avatarSize, avatarSize);
    } else {
      ctx.fillStyle = this.AWAKIN_SUN;
      ctx.fillRect(padX, footerCenterY - avatarSize / 2, avatarSize, avatarSize);
      ctx.fillStyle = '#FFFFFF';
      ctx.font = `900 26px ${this.FONT}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText((data.userFullName || data.userName).charAt(0).toUpperCase(), avCenterX, footerCenterY);
    }
    ctx.restore();

    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = '#FFFFFF';
    ctx.font = `900 26px ${this.FONT}`;
    ctx.fillText(`@${data.userName}`, padX + avatarSize + 20, footerCenterY - 4);

    ctx.fillStyle = this.AWAKIN_SUN;
    ctx.font = `800 18px ${this.FONT}`;
    ctx.fillText('ENTRENANDO CON AWAKIN APP', padX + avatarSize + 20, footerCenterY + 24);

    ctx.textAlign = 'right';
    ctx.fillStyle = 'rgba(255,255,255,0.55)';
    ctx.font = `800 20px ${this.FONT}`;
    ctx.fillText('awakin.app', this.WIDTH - padX, footerCenterY + 6);

    return canvas.toDataURL('image/png', 0.95);
  }

  private drawHeader(
    ctx: CanvasRenderingContext2D,
    awakinLogo: HTMLImageElement | null,
    kinLogo: HTMLImageElement | null,
    kinName?: string | null
  ): number {
    const startY = 64;
    const logoSize = 84;
    const logoX = 60;

    // Logo de Awakin (PNG sin fondo y sin recortes)
    ctx.save();
    if (awakinLogo) {
      this.drawImageContain(ctx, awakinLogo, logoX, startY, logoSize, logoSize);
    } else {
      ctx.fillStyle = this.AWAKIN_SUN;
      ctx.font = `900 34px ${this.FONT}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('A', logoX + logoSize / 2, startY + logoSize / 2);
    }
    ctx.restore();

    // Logo del Kin superpuesto (PNG sin fondo y sin recortes, solo si pertenece a uno)
    if (kinLogo) {
      const badgeSize = 52;
      const badgeX = logoX + logoSize - badgeSize / 2 + 4;
      const badgeY = startY + logoSize - badgeSize / 2 + 2;

      ctx.save();
      this.drawImageContain(ctx, kinLogo, badgeX, badgeY, badgeSize, badgeSize);
      ctx.restore();
    }

    // Título y Subtítulo
    const textX = logoX + logoSize + (kinLogo ? 36 : 24);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';

    ctx.fillStyle = this.AWAKIN_SUN;
    ctx.font = `900 18px ${this.FONT}`;
    const brandTag = kinLogo && kinName ? `AWAKIN  ×  ${kinName.toUpperCase()}` : 'AWAKIN';
    ctx.fillText(brandTag, textX, startY + 28);

    ctx.fillStyle = this.TEXT_PRIMARY;
    ctx.font = `900 44px ${this.FONT}`;
    ctx.fillText('MI PROGRESO', textX, startY + 76);

    // Línea divisoria sutil
    const lineY = startY + logoSize + 28;
    ctx.strokeStyle = this.BORDER_COLOR;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(54, lineY);
    ctx.lineTo(this.WIDTH - 54, lineY);
    ctx.stroke();

    return lineY;
  }

  private getAngleSlot(rec: ProgressMetricRecord, photoView: Exclude<ProgressPhotoView, 'all'>): { label: string; url?: string | null } {
    if (photoView === 'frontal') return { label: 'FRONTAL', url: rec.foto_frontal_url };
    if (photoView === 'lateral') return { label: 'LATERAL', url: rec.foto_lateral_url };
    return { label: 'TRASERA', url: rec.foto_espalda_url };
  }

  private async drawPhotoCollage(
    ctx: CanvasRenderingContext2D,
    records: ProgressMetricRecord[],
    topY: number,
    availableHeight: number,
    photoView: ProgressPhotoView = 'all'
  ): Promise<void> {
    const count = records.length;
    const sidePadding = 54;
    const gridWidth = this.WIDTH - sidePadding * 2;

    // Modo ángulo único (solo Frontal, solo Lateral o solo Trasera/Espalda)
    if (photoView !== 'all') {
      const cols = count === 1 ? 1 : count === 2 ? 2 : count === 3 ? 3 : 2;
      const rows = count <= 3 ? 1 : 2;
      const colGap = cols === 1 ? 0 : 20;
      const rowGap = rows === 1 ? 0 : 26;
      const labelHeight = 40;

      const maxCellW = (gridWidth - colGap * (cols - 1)) / cols;
      const maxRowH = (availableHeight - rowGap * (rows - 1)) / rows;
      const maxPhotoH = maxRowH - labelHeight;

      const idealW = cols === 1 ? Math.min(gridWidth * 0.78, maxPhotoH * (3 / 4)) : Math.min(maxCellW, maxPhotoH * (3 / 4));
      const photoWidth = Math.max(180, idealW);
      const photoHeight = Math.min(maxPhotoH, photoWidth * (4 / 3));

      const totalBlockH = rows * (labelHeight + photoHeight) + (rows - 1) * rowGap;
      const startTopY = topY + Math.max(0, (availableHeight - totalBlockH) / 2);

      const slots = records.map((rec) => this.getAngleSlot(rec, photoView));
      const loadedImgs = await Promise.all(
        slots.map((s) => (s.url ? this.safeLoadImage(s.url) : Promise.resolve(null)))
      );

      for (let i = 0; i < count; i++) {
        const rec = records[i];
        const row = rows === 1 ? 0 : Math.floor(i / 2);
        const col = rows === 1 ? i : i % 2;
        const rowItemsCount = rows === 1 ? count : Math.min(2, count - row * 2);
        const rowTotalW = rowItemsCount * photoWidth + (rowItemsCount - 1) * colGap;
        const rowStartX = (this.WIDTH - rowTotalW) / 2;

        const px = rowStartX + col * (photoWidth + colGap);
        const cellTopY = startTopY + row * (labelHeight + photoHeight + rowGap);
        const py = cellTopY + labelHeight;

        const dateText = this.formatDateSpanish(rec.timestamp).toUpperCase();
        let pillTitle = dateText;
        if (count === 2) {
          pillTitle = i === 0 ? `ANTES • ${dateText}` : `AHORA • ${dateText}`;
        } else if (count > 2) {
          if (i === 0) pillTitle = `INICIO • ${dateText}`;
          else if (i === count - 1) pillTitle = `ACTUAL • ${dateText}`;
        }

        // Pill de fecha centrada sobre cada foto
        ctx.save();
        ctx.font = `800 ${cols === 3 ? 15 : 18}px ${this.FONT}`;
        const pillW = Math.min(photoWidth, ctx.measureText(pillTitle).width + 28);
        const pillH = 28;
        const pillX = px + (photoWidth - pillW) / 2;
        const isLatest = i === count - 1;
        this.roundRect(ctx, pillX, cellTopY + 4, pillW, pillH, 14);
        ctx.fillStyle = isLatest ? 'rgba(254, 151, 10, 0.14)' : '#F5F5F4';
        ctx.fill();
        ctx.strokeStyle = isLatest ? 'rgba(254, 151, 10, 0.45)' : this.BORDER_COLOR;
        ctx.lineWidth = 1.5;
        ctx.stroke();

        ctx.fillStyle = isLatest ? '#C2410C' : this.TEXT_SECONDARY;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(pillTitle, px + photoWidth / 2, cellTopY + 4 + pillH / 2 + 1);
        ctx.restore();

        // Tarjeta de foto
        const img = loadedImgs[i];
        ctx.save();
        ctx.shadowColor = 'rgba(28, 25, 23, 0.08)';
        ctx.shadowBlur = 16;
        ctx.shadowOffsetY = 6;
        this.roundRect(ctx, px, py, photoWidth, photoHeight, 22);
        ctx.fillStyle = '#FFFFFF';
        ctx.fill();
        ctx.restore();

        ctx.save();
        this.roundRect(ctx, px, py, photoWidth, photoHeight, 22);
        ctx.clip();

        if (img) {
          this.drawImageCover(ctx, img, px, py, photoWidth, photoHeight);
          const grad = ctx.createLinearGradient(0, py + photoHeight - 60, 0, py + photoHeight);
          grad.addColorStop(0, 'rgba(0,0,0,0)');
          grad.addColorStop(1, 'rgba(0,0,0,0.62)');
          ctx.fillStyle = grad;
          ctx.fillRect(px, py + photoHeight - 60, photoWidth, 60);

          ctx.fillStyle = '#FFFFFF';
          ctx.font = `800 16px ${this.FONT}`;
          ctx.textAlign = 'left';
          ctx.textBaseline = 'bottom';
          ctx.fillText(slots[i].label, px + 16, py + photoHeight - 14);
        } else {
          ctx.fillStyle = '#F5F5F4';
          ctx.fillRect(px, py, photoWidth, photoHeight);
          ctx.fillStyle = this.TEXT_MUTED;
          ctx.font = `700 16px ${this.FONT}`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(slots[i].label, px + photoWidth / 2, py + photoHeight / 2 - 10);
          ctx.font = `500 14px ${this.FONT}`;
          ctx.fillText('Sin foto', px + photoWidth / 2, py + photoHeight / 2 + 14);
        }
        ctx.restore();

        ctx.save();
        this.roundRect(ctx, px, py, photoWidth, photoHeight, 22);
        ctx.strokeStyle = '#FFFFFF';
        ctx.lineWidth = 4;
        ctx.stroke();
        ctx.strokeStyle = this.BORDER_COLOR;
        ctx.lineWidth = 1.5;
        ctx.stroke();
        ctx.restore();
      }
      return;
    }

    const colGap = 18;
    const cardWidth = (gridWidth - colGap * 2) / 3;
    const rowGap = count >= 3 ? 22 : 34;
    const labelHeight = 38;

    // Altura máxima por fila respetando aspect ratio 3:4 y espacio disponible
    const maxRowHeight = (availableHeight - rowGap * (count - 1)) / count;
    const idealPhotoHeight = cardWidth * (4 / 3);
    const photoHeight = Math.min(idealPhotoHeight, maxRowHeight - labelHeight);
    const photoWidth = count >= 3 ? Math.min(cardWidth, photoHeight * (3 / 4)) : cardWidth;

    const totalRowHeight = labelHeight + photoHeight;
    const totalContentHeight = count * totalRowHeight + (count - 1) * rowGap;
    let currentY = topY + Math.max(0, (availableHeight - totalContentHeight) / 2);

    for (let i = 0; i < count; i++) {
      const rec = records[i];
      const dateText = this.formatDateSpanish(rec.timestamp).toUpperCase();
      let rowTitle = dateText;
      if (count === 2) {
        rowTitle = i === 0 ? `ANTES  •  ${dateText}` : `AHORA  •  ${dateText}`;
      } else if (count > 2) {
        if (i === 0) rowTitle = `INICIO  •  ${dateText}`;
        else if (i === count - 1) rowTitle = `ACTUAL  •  ${dateText}`;
      }

      // Pill de fecha / etapa
      ctx.save();
      ctx.font = `800 20px ${this.FONT}`;
      const textWidth = ctx.measureText(rowTitle).width;
      const pillW = textWidth + 36;
      const pillH = 30;
      const pillX = (this.WIDTH - pillW) / 2;

      const isLatest = i === count - 1;
      this.roundRect(ctx, pillX, currentY, pillW, pillH, 15);
      ctx.fillStyle = isLatest ? 'rgba(254, 151, 10, 0.14)' : '#F5F5F4';
      ctx.fill();
      ctx.strokeStyle = isLatest ? 'rgba(254, 151, 10, 0.45)' : this.BORDER_COLOR;
      ctx.lineWidth = 1.5;
      ctx.stroke();

      ctx.fillStyle = isLatest ? '#C2410C' : this.TEXT_SECONDARY;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(rowTitle, this.WIDTH / 2, currentY + pillH / 2 + 1);
      ctx.restore();

      const photosY = currentY + labelHeight;
      const rowTotalW = photoWidth * 3 + colGap * 2;
      const startX = (this.WIDTH - rowTotalW) / 2;

      const photoSlots: Array<{ label: string; url?: string | null }> = [
        { label: 'FRONTAL', url: rec.foto_frontal_url },
        { label: 'LATERAL', url: rec.foto_lateral_url },
        { label: 'ESPALDA', url: rec.foto_espalda_url }
      ];

      const loadedPhotos = await Promise.all(
        photoSlots.map(slot => (slot.url ? this.safeLoadImage(slot.url) : Promise.resolve(null)))
      );

      for (let col = 0; col < 3; col++) {
        const px = startX + col * (photoWidth + colGap);
        const py = photosY;
        const img = loadedPhotos[col];

        ctx.save();
        // Sombra sutil
        ctx.shadowColor = 'rgba(28, 25, 23, 0.08)';
        ctx.shadowBlur = 16;
        ctx.shadowOffsetY = 6;
        this.roundRect(ctx, px, py, photoWidth, photoHeight, 20);
        ctx.fillStyle = '#FFFFFF';
        ctx.fill();
        ctx.restore();

        ctx.save();
        this.roundRect(ctx, px, py, photoWidth, photoHeight, 20);
        ctx.clip();

        if (img) {
          this.drawImageCover(ctx, img, px, py, photoWidth, photoHeight);
          // Gradiente oscuro sutil abajo para legibilidad del tag
          const grad = ctx.createLinearGradient(0, py + photoHeight - 54, 0, py + photoHeight);
          grad.addColorStop(0, 'rgba(0,0,0,0)');
          grad.addColorStop(1, 'rgba(0,0,0,0.62)');
          ctx.fillStyle = grad;
          ctx.fillRect(px, py + photoHeight - 54, photoWidth, 54);

          ctx.fillStyle = '#FFFFFF';
          ctx.font = `800 14px ${this.FONT}`;
          ctx.textAlign = 'left';
          ctx.textBaseline = 'bottom';
          ctx.fillText(photoSlots[col].label, px + 14, py + photoHeight - 12);
        } else {
          ctx.fillStyle = '#F5F5F4';
          ctx.fillRect(px, py, photoWidth, photoHeight);
          ctx.fillStyle = this.TEXT_MUTED;
          ctx.font = `700 15px ${this.FONT}`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(photoSlots[col].label, px + photoWidth / 2, py + photoHeight / 2 - 10);
          ctx.font = `500 13px ${this.FONT}`;
          ctx.fillText('Sin foto', px + photoWidth / 2, py + photoHeight / 2 + 14);
        }
        ctx.restore();

        // Borde crisp
        ctx.save();
        this.roundRect(ctx, px, py, photoWidth, photoHeight, 20);
        ctx.strokeStyle = '#FFFFFF';
        ctx.lineWidth = 4;
        ctx.stroke();
        ctx.strokeStyle = this.BORDER_COLOR;
        ctx.lineWidth = 1.5;
        ctx.stroke();
        ctx.restore();
      }

      currentY += totalRowHeight + rowGap;
    }
  }

  private drawChartsView(
    ctx: CanvasRenderingContext2D,
    records: ProgressMetricRecord[],
    topY: number,
    availableHeight: number,
    weightUnit: 'kg' | 'lb'
  ): void {
    const padX = 54;
    const cardW = this.WIDTH - padX * 2;
    const gap = 28;
    const cardH = Math.min(460, (availableHeight - gap) / 2);
    const totalH = cardH * 2 + gap;
    const startY = topY + Math.max(0, (availableHeight - totalH) / 2);

    // Card 1: Evolución de Peso
    this.drawLightCard(ctx, padX, startY, cardW, cardH);
    ctx.fillStyle = this.TEXT_PRIMARY;
    ctx.font = `800 26px ${this.FONT}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.fillText(`Evolución de Peso (${weightUnit.toUpperCase()})`, padX + 32, startY + 48);

    this.drawWeightChartLight(ctx, records, padX + 28, startY + 72, cardW - 56, cardH - 100, weightUnit);

    // Card 2: Medidas Corporales
    const card2Y = startY + cardH + gap;
    this.drawLightCard(ctx, padX, card2Y, cardW, cardH);
    ctx.fillStyle = this.TEXT_PRIMARY;
    ctx.font = `800 26px ${this.FONT}`;
    ctx.fillText('Medidas Corporales (cm)', padX + 32, card2Y + 48);

    this.drawMetricsChartLight(ctx, records, padX + 28, card2Y + 72, cardW - 56, cardH - 132);

    // Leyenda inferior
    const legendY = card2Y + cardH - 28;
    const items = [
      { label: 'Cadera', color: this.SKY },
      { label: 'Cintura', color: this.AWAKIN_SUN },
      { label: 'Pecho', color: this.PINK }
    ];
    let lx = this.WIDTH / 2 - 190;
    ctx.font = `700 18px ${this.FONT}`;
    ctx.textBaseline = 'middle';
    items.forEach(item => {
      ctx.fillStyle = item.color;
      ctx.beginPath();
      ctx.arc(lx, legendY, 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = this.TEXT_SECONDARY;
      ctx.fillText(item.label, lx + 16, legendY);
      lx += 135;
    });
  }

  private drawWeightChartLight(
    ctx: CanvasRenderingContext2D,
    records: ProgressMetricRecord[],
    x: number,
    y: number,
    width: number,
    height: number,
    unit: 'kg' | 'lb'
  ): void {
    const pts = records
      .filter(r => r.peso != null && r.peso > 0)
      .map(r => ({
        val: this.convertWeight(r.peso!, r.unidad_peso, unit),
        date: this.formatShortDate(r.timestamp)
      }));

    if (pts.length === 0) {
      ctx.fillStyle = this.TEXT_MUTED;
      ctx.font = `600 20px ${this.FONT}`;
      ctx.textAlign = 'center';
      ctx.fillText('Sin registros de peso', x + width / 2, y + height / 2);
      return;
    }

    const minV = Math.min(...pts.map(p => p.val));
    const maxV = Math.max(...pts.map(p => p.val));
    const pad = Math.max((maxV - minV) * 0.25, 2);
    const yMin = Math.floor(minV - pad);
    const yMax = Math.ceil(maxV + pad);
    const range = Math.max(yMax - yMin, 1);

    const padL = 62;
    const padR = 24;
    const padT = 16;
    const padB = 38;
    const plotW = width - padL - padR;
    const plotH = height - padT - padB;

    // Gridlines
    for (let i = 0; i <= 4; i++) {
      const ratio = i / 4;
      const ly = y + padT + plotH - ratio * plotH;
      const lVal = Math.round(yMin + ratio * range);

      ctx.strokeStyle = '#E7E5E4';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([6, 6]);
      ctx.beginPath();
      ctx.moveTo(x + padL, ly);
      ctx.lineTo(x + padL + plotW, ly);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.fillStyle = this.TEXT_MUTED;
      ctx.font = `700 16px ${this.FONT}`;
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      ctx.fillText(lVal.toString(), x + padL - 12, ly);
    }

    const coords = pts.map((p, i) => ({
      px: x + padL + (pts.length === 1 ? plotW / 2 : (i / (pts.length - 1)) * plotW),
      py: y + padT + plotH - ((p.val - yMin) / range) * plotH,
      val: p.val,
      date: p.date
    }));

    // Área
    if (coords.length > 1) {
      const grad = ctx.createLinearGradient(0, y + padT, 0, y + padT + plotH);
      grad.addColorStop(0, 'rgba(16, 185, 129, 0.22)');
      grad.addColorStop(1, 'rgba(16, 185, 129, 0.0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(coords[0].px, y + padT + plotH);
      coords.forEach(c => ctx.lineTo(c.px, c.py));
      ctx.lineTo(coords[coords.length - 1].px, y + padT + plotH);
      ctx.closePath();
      ctx.fill();

      // Línea
      ctx.strokeStyle = this.EMERALD;
      ctx.lineWidth = 5;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      coords.forEach((c, i) => (i === 0 ? ctx.moveTo(c.px, c.py) : ctx.lineTo(c.px, c.py)));
      ctx.stroke();
    }

    // Puntos + etiquetas
    coords.forEach(c => {
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.arc(c.px, c.py, 8, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = this.EMERALD;
      ctx.lineWidth = 4;
      ctx.stroke();

      ctx.fillStyle = this.TEXT_PRIMARY;
      ctx.font = `800 16px ${this.FONT}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      ctx.fillText(`${c.val.toFixed(1)}`, c.px, c.py - 12);

      ctx.fillStyle = this.TEXT_SECONDARY;
      ctx.font = `700 15px ${this.FONT}`;
      ctx.textBaseline = 'top';
      ctx.fillText(c.date, c.px, y + padT + plotH + 12);
    });
  }

  private drawMetricsChartLight(
    ctx: CanvasRenderingContext2D,
    records: ProgressMetricRecord[],
    x: number,
    y: number,
    width: number,
    height: number
  ): void {
    const valid = records.filter(r => r.cadera || r.cintura || r.pecho);
    if (valid.length === 0) {
      ctx.fillStyle = this.TEXT_MUTED;
      ctx.font = `600 20px ${this.FONT}`;
      ctx.textAlign = 'center';
      ctx.fillText('Sin registros de medidas corporales', x + width / 2, y + height / 2);
      return;
    }

    const allVals: number[] = [];
    valid.forEach(r => {
      if (r.cadera) allVals.push(r.cadera);
      if (r.cintura) allVals.push(r.cintura);
      if (r.pecho) allVals.push(r.pecho);
    });

    const minV = Math.min(...allVals);
    const maxV = Math.max(...allVals);
    const pad = Math.max((maxV - minV) * 0.2, 4);
    const yMin = Math.floor(minV - pad);
    const yMax = Math.ceil(maxV + pad);
    const range = Math.max(yMax - yMin, 1);

    const padL = 62;
    const padR = 24;
    const padT = 16;
    const padB = 34;
    const plotW = width - padL - padR;
    const plotH = height - padT - padB;

    for (let i = 0; i <= 4; i++) {
      const ratio = i / 4;
      const ly = y + padT + plotH - ratio * plotH;
      const lVal = Math.round(yMin + ratio * range);

      ctx.strokeStyle = '#E7E5E4';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([6, 6]);
      ctx.beginPath();
      ctx.moveTo(x + padL, ly);
      ctx.lineTo(x + padL + plotW, ly);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.fillStyle = this.TEXT_MUTED;
      ctx.font = `700 16px ${this.FONT}`;
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      ctx.fillText(lVal.toString(), x + padL - 12, ly);
    }

    const drawSeries = (getter: (r: ProgressMetricRecord) => number | null | undefined, color: string) => {
      const pts: Array<{ px: number; py: number; date: string }> = [];
      valid.forEach((r, i) => {
        const val = getter(r);
        if (val != null && val > 0) {
          pts.push({
            px: x + padL + (valid.length === 1 ? plotW / 2 : (i / (valid.length - 1)) * plotW),
            py: y + padT + plotH - ((val - yMin) / range) * plotH,
            date: this.formatShortDate(r.timestamp)
          });
        }
      });

      if (pts.length > 1) {
        ctx.strokeStyle = color;
        ctx.lineWidth = 4;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.beginPath();
        pts.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.px, p.py) : ctx.lineTo(p.px, p.py)));
        ctx.stroke();
      }

      pts.forEach(p => {
        ctx.fillStyle = '#FFFFFF';
        ctx.beginPath();
        ctx.arc(p.px, p.py, 7, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = color;
        ctx.lineWidth = 3.5;
        ctx.stroke();
      });
    };

    drawSeries(r => r.cadera, this.SKY);
    drawSeries(r => r.cintura, this.AWAKIN_SUN);
    drawSeries(r => r.pecho, this.PINK);

    // Fechas eje X
    valid.forEach((r, i) => {
      const px = x + padL + (valid.length === 1 ? plotW / 2 : (i / (valid.length - 1)) * plotW);
      ctx.fillStyle = this.TEXT_SECONDARY;
      ctx.font = `700 15px ${this.FONT}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillText(this.formatShortDate(r.timestamp), px, y + padT + plotH + 10);
    });
  }

  private drawMetricsComparisonCard(
    ctx: CanvasRenderingContext2D,
    records: ProgressMetricRecord[],
    x: number,
    y: number,
    width: number,
    height: number,
    weightUnit: 'kg' | 'lb',
    tmbKcal?: number | null
  ): void {
    this.drawLightCard(ctx, x, y, width, height);

    const isComparison = records.length >= 2;
    const first = records[0];
    const last = records[records.length - 1];

    // Título del bloque
    ctx.fillStyle = this.TEXT_PRIMARY;
    ctx.font = `900 22px ${this.FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    ctx.fillText(isComparison ? 'LOGROS  •  INICIO VS ACTUAL' : 'MIS MEDIDAS', x + width / 2, y + 46);

    // Construir columnas dinámicas
    interface MetricCell {
      label: string;
      value: string;
      delta?: string;
      deltaGood?: boolean;
    }

    const cells: MetricCell[] = [];

    if (last?.peso) {
      const lastW = this.convertWeight(last.peso, last.unidad_peso, weightUnit);
      let delta: string | undefined;
      let deltaGood = true;
      if (isComparison && first?.peso) {
        const firstW = this.convertWeight(first.peso, first.unidad_peso, weightUnit);
        const diff = Number((lastW - firstW).toFixed(1));
        delta = `${diff > 0 ? '+' : ''}${diff} ${weightUnit}`;
        deltaGood = diff <= 0;
      }
      cells.push({
        label: 'PESO',
        value: `${lastW.toFixed(1)} ${weightUnit}`,
        delta,
        deltaGood
      });
    }

    if (last?.cintura) {
      let delta: string | undefined;
      let deltaGood = true;
      if (isComparison && first?.cintura) {
        const diff = Number((last.cintura - first.cintura).toFixed(1));
        delta = `${diff > 0 ? '+' : ''}${diff} cm`;
        deltaGood = diff <= 0;
      }
      cells.push({
        label: 'CINTURA',
        value: `${last.cintura} cm`,
        delta,
        deltaGood
      });
    }

    if (last?.cadera) {
      let delta: string | undefined;
      if (isComparison && first?.cadera) {
        const diff = Number((last.cadera - first.cadera).toFixed(1));
        delta = `${diff > 0 ? '+' : ''}${diff} cm`;
      }
      cells.push({
        label: 'CADERA',
        value: `${last.cadera} cm`,
        delta,
        deltaGood: true
      });
    }

    if (last?.pecho) {
      let delta: string | undefined;
      if (isComparison && first?.pecho) {
        const diff = Number((last.pecho - first.pecho).toFixed(1));
        delta = `${diff > 0 ? '+' : ''}${diff} cm`;
      }
      cells.push({
        label: 'PECHO',
        value: `${last.pecho} cm`,
        delta,
        deltaGood: true
      });
    }

    if (tmbKcal && cells.length < 4) {
      cells.push({
        label: 'TMB ACTUAL',
        value: `${tmbKcal} kcal`
      });
    }

    if (cells.length === 0) {
      ctx.fillStyle = this.TEXT_MUTED;
      ctx.font = `600 20px ${this.FONT}`;
      ctx.fillText('Sin medidas registradas en los check-ins seleccionados', x + width / 2, y + height / 2 + 12);
      return;
    }

    const colW = (width - 40) / cells.length;
    const startX = x + 20;
    const centerY = y + 132;

    cells.forEach((cell, idx) => {
      const cx = startX + colW * idx + colW / 2;

      // Separador vertical sutil entre columnas
      if (idx > 0) {
        ctx.strokeStyle = '#F5F5F4';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(startX + colW * idx, y + 76);
        ctx.lineTo(startX + colW * idx, y + height - 28);
        ctx.stroke();
      }

      ctx.fillStyle = this.TEXT_MUTED;
      ctx.font = `800 17px ${this.FONT}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'alphabetic';
      ctx.fillText(cell.label, cx, centerY - 34);

      ctx.fillStyle = this.TEXT_PRIMARY;
      ctx.font = `900 36px ${this.FONT}`;
      ctx.fillText(cell.value, cx, centerY + 12);

      if (cell.delta) {
        ctx.fillStyle = cell.deltaGood ? this.EMERALD : this.AWAKIN_SUN;
        ctx.font = `800 20px ${this.FONT}`;
        ctx.fillText(cell.delta, cx, centerY + 48);
      }
    });
  }

  private drawFooter(
    ctx: CanvasRenderingContext2D,
    userAvatar: HTMLImageElement | null,
    userName: string,
    userFullName?: string | null
  ): void {
    const footerCenterY = this.HEIGHT - 78;
    const avatarSize = 68;
    const handleText = `@${userName.replace(/^@/, '')}`;

    ctx.font = `800 26px ${this.FONT}`;
    const textW = ctx.measureText(handleText).width;
    const totalW = avatarSize + 18 + textW;
    const startX = (this.WIDTH - totalW) / 2;

    // Avatar circular con borde Awakin Sun
    const avCenterX = startX + avatarSize / 2;
    const avCenterY = footerCenterY;

    ctx.save();
    ctx.beginPath();
    ctx.arc(avCenterX, avCenterY, avatarSize / 2 + 3, 0, Math.PI * 2);
    ctx.fillStyle = '#FFFFFF';
    ctx.fill();
    ctx.strokeStyle = this.AWAKIN_SUN;
    ctx.lineWidth = 3.5;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(avCenterX, avCenterY, avatarSize / 2, 0, Math.PI * 2);
    ctx.clip();

    if (userAvatar) {
      this.drawImageCover(ctx, userAvatar, startX, avCenterY - avatarSize / 2, avatarSize, avatarSize);
    } else {
      ctx.fillStyle = '#FED7AA';
      ctx.fillRect(startX, avCenterY - avatarSize / 2, avatarSize, avatarSize);
      ctx.fillStyle = '#C2410C';
      ctx.font = `900 26px ${this.FONT}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText((userFullName || userName).charAt(0).toUpperCase(), avCenterX, avCenterY);
    }
    ctx.restore();

    // Username
    ctx.fillStyle = this.TEXT_PRIMARY;
    ctx.font = `800 26px ${this.FONT}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(handleText, startX + avatarSize + 18, footerCenterY);
  }

  private drawLightCard(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number): void {
    ctx.save();
    ctx.shadowBlur = 24;
    ctx.shadowOffsetY = 8;
    this.roundRect(ctx, x, y, w, h, 28);
    ctx.fillStyle = this.CARD_BG;
    ctx.fill();
    ctx.restore();

    ctx.save();
    this.roundRect(ctx, x, y, w, h, 28);
    ctx.strokeStyle = this.BORDER_COLOR;
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.restore();
  }

  private drawImageCoverTransformed(
    ctx: CanvasRenderingContext2D,
    img: HTMLImageElement,
    x: number,
    y: number,
    w: number,
    h: number,
    transform?: ProgressCellTransform
  ): void {
    const imgW = img.naturalWidth || img.width || w;
    const imgH = img.naturalHeight || img.height || h;
    const imgRatio = imgW / imgH;
    const boxRatio = w / h;

    // Tamaño completo sin recortar (cover natural) para que al mover o alejar aparezca el resto real de la foto
    let drawW: number;
    let drawH: number;
    if (imgRatio > boxRatio) {
      drawH = h;
      drawW = h * imgRatio;
    } else {
      drawW = w;
      drawH = w / imgRatio;
    }

    const offsetX = Number(transform?.offsetX || 0);
    const offsetY = Number(transform?.offsetY || 0);
    const scale = Math.max(0.45, Math.min(4, Number(transform?.scale || 1)));
    const sx = scale * (transform?.flipX ? -1 : 1);
    const sy = scale * (transform?.flipY ? -1 : 1);

    ctx.save();
    // offsetX/offsetY se aplican como % del tamaño de la imagen dibujada (idéntico a CSS translate en img)
    ctx.translate(x + w / 2 + offsetX * drawW, y + h / 2 + offsetY * drawH);
    ctx.scale(sx, sy);
    ctx.drawImage(img, -drawW / 2, -drawH / 2, drawW, drawH);
    ctx.restore();
  }

  private drawImageCover(
    ctx: CanvasRenderingContext2D,
    img: HTMLImageElement,
    x: number,
    y: number,
    w: number,
    h: number
  ): void {
    const imgRatio = img.width / img.height;
    const boxRatio = w / h;
    let sx = 0, sy = 0, sw = img.width, sh = img.height;

    if (imgRatio > boxRatio) {
      sw = img.height * boxRatio;
      sx = (img.width - sw) / 2;
    } else {
      sh = img.width / boxRatio;
      sy = (img.height - sh) / 2;
    }
    ctx.drawImage(img, sx, sy, sw, sh, x, y, w, h);
  }

  private drawImageContain(
    ctx: CanvasRenderingContext2D,
    img: HTMLImageElement,
    x: number,
    y: number,
    w: number,
    h: number
  ): void {
    const imgRatio = img.width / img.height;
    const boxRatio = w / h;
    let drawW = w;
    let drawH = h;

    if (imgRatio > boxRatio) {
      drawH = w / imgRatio;
    } else {
      drawW = h * imgRatio;
    }

    const dx = x + (w - drawW) / 2;
    const dy = y + (h - drawH) / 2;
    ctx.drawImage(img, dx, dy, drawW, drawH);
  }

  private roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r);
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
  }

  /**
   * Versión IG Layout Full-Bleed:
   * - Todas las fotos juntas rellenando el 100% del lienzo 9:16 (sin espacios ni labels Frontal/Lateral/Espalda)
   * - Logos de Awakin + Kin superpuestos en overlay arriba
   * - Fechas de cada log en overlay alineadas a la derecha
   * - Backdrop translúcido abajo con comparación de medidas/logros y avatar/nombre del usuario
   */
  private async renderFullBleedCollage(
    ctx: CanvasRenderingContext2D,
    records: ProgressMetricRecord[],
    awakinLogo: HTMLImageElement | null,
    kinLogo: HTMLImageElement | null,
    userAvatar: HTMLImageElement | null,
    data: ShareChartData
  ): Promise<void> {
    const count = records.length;
    const photoView: ProgressPhotoView = data.photoView || 'all';

    // 1. Dibujar todas las fotos edge-to-edge sin ningún espacio ni borde
    if (photoView !== 'all') {
      const slots = records.map((rec) => this.getAngleSlot(rec, photoView));
      const imgs = await Promise.all(
        slots.map((s) => (s.url ? this.safeLoadImage(s.url) : Promise.resolve(null)))
      );

      const cols = count === 1 ? 1 : count === 2 ? 2 : count === 3 ? 3 : 2;
      const rows = count <= 3 ? 1 : 2;
      const cellW = this.WIDTH / cols;
      const cellH = this.HEIGHT / rows;

      for (let i = 0; i < count; i++) {
        const col = rows === 1 ? i : i % 2;
        const row = rows === 1 ? 0 : Math.floor(i / 2);
        const cx = col * cellW;
        const cy = row * cellH;
        const img = imgs[i];
        const cellKey = `${records[i].id}_${photoView}`;
        const transform = data.cellTransforms?.[cellKey];

        ctx.save();
        ctx.beginPath();
        ctx.rect(cx, cy, Math.ceil(cellW) + 1, Math.ceil(cellH) + 1);
        ctx.clip();

        if (img) {
          this.drawImageCoverTransformed(ctx, img, cx, cy, cellW, cellH, transform);
        } else {
          ctx.fillStyle = '#1C1917';
          ctx.fillRect(cx, cy, cellW, cellH);
          ctx.fillStyle = 'rgba(255, 255, 255, 0.32)';
          ctx.font = `700 22px ${this.FONT}`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(`Sin foto (${slots[i].label})`, cx + cellW / 2, cy + cellH / 2);
        }
        ctx.restore();
      }

      // Líneas divisoras sutiles entre fotos de comparación
      if (count > 1) {
        ctx.save();
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)';
        ctx.lineWidth = 3;
        for (let c = 1; c < cols; c++) {
          ctx.beginPath();
          ctx.moveTo(c * cellW, 0);
          ctx.lineTo(c * cellW, this.HEIGHT);
          ctx.stroke();
        }
        if (rows === 2) {
          ctx.beginPath();
          ctx.moveTo(0, cellH);
          ctx.lineTo(this.WIDTH, cellH);
          ctx.stroke();
        }
        ctx.restore();
      }
    } else {
      const rowH = this.HEIGHT / count;
      const colW = this.WIDTH / 3;

      for (let i = 0; i < count; i++) {
        const rec = records[i];
        const rowY = i * rowH;
        const urls = [rec.foto_frontal_url, rec.foto_lateral_url, rec.foto_espalda_url];
        const imgs = await Promise.all(urls.map(u => (u ? this.safeLoadImage(u) : Promise.resolve(null))));

        const angleKeys = ['frontal', 'lateral', 'espalda'];
        for (let col = 0; col < 3; col++) {
          const cx = col * colW;
          const img = imgs[col];
          const cellKey = `${rec.id}_${angleKeys[col]}`;
          const transform = data.cellTransforms?.[cellKey];

          ctx.save();
          ctx.beginPath();
          ctx.rect(cx, rowY, Math.ceil(colW) + 1, Math.ceil(rowH) + 1);
          ctx.clip();

          if (img) {
            this.drawImageCoverTransformed(ctx, img, cx, rowY, colW, rowH, transform);
          } else {
            ctx.fillStyle = '#1C1917';
            ctx.fillRect(cx, rowY, colW, rowH);
            ctx.fillStyle = 'rgba(255, 255, 255, 0.25)';
            ctx.font = `600 18px ${this.FONT}`;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText('Sin foto', cx + colW / 2, rowY + rowH / 2);
          }
          ctx.restore();
        }
      }
    }

    // 2. Scrim degradado superior para legibilidad del header overlay
    const topScrim = ctx.createLinearGradient(0, 0, 0, 250);
    topScrim.addColorStop(0, 'rgba(0, 0, 0, 0.65)');
    topScrim.addColorStop(0.6, 'rgba(0, 0, 0, 0.28)');
    topScrim.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = topScrim;
    ctx.fillRect(0, 0, this.WIDTH, 250);

    // 3. Scrim degradado inferior para legibilidad del backdrop y footer
    const bottomScrimH = Math.min(560, Math.round(this.HEIGHT * 0.36));
    const bottomScrim = ctx.createLinearGradient(0, this.HEIGHT - bottomScrimH, 0, this.HEIGHT);
    bottomScrim.addColorStop(0, 'rgba(0, 0, 0, 0)');
    bottomScrim.addColorStop(0.45, 'rgba(0, 0, 0, 0.42)');
    bottomScrim.addColorStop(1, 'rgba(0, 0, 0, 0.78)');
    ctx.fillStyle = bottomScrim;
    ctx.fillRect(0, this.HEIGHT - bottomScrimH, this.WIDTH, bottomScrimH);

    // 4. Overlay Logos Awakin + Kin arriba a la izquierda (PNG sin fondo y sin recortes)
    const startY = 52;
    const logoSize = 76;
    const logoX = 48;

    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.45)';
    ctx.shadowBlur = 12;
    if (awakinLogo) {
      this.drawImageContain(ctx, awakinLogo, logoX, startY, logoSize, logoSize);
    } else {
      ctx.fillStyle = this.AWAKIN_SUN;
      ctx.font = `900 32px ${this.FONT}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('A', logoX + logoSize / 2, startY + logoSize / 2);
    }
    ctx.restore();

    if (kinLogo) {
      const badgeSize = 48;
      const badgeX = logoX + logoSize - badgeSize / 2 + 2;
      const badgeY = startY + logoSize - badgeSize / 2 + 2;

      ctx.save();
      ctx.shadowColor = 'rgba(0, 0, 0, 0.45)';
      ctx.shadowBlur = 10;
      this.drawImageContain(ctx, kinLogo, badgeX, badgeY, badgeSize, badgeSize);
      ctx.restore();
    }

    const textX = logoX + logoSize + (kinLogo ? 32 : 20);
    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.65)';
    ctx.shadowBlur = 10;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = this.AWAKIN_SUN;
    ctx.font = `900 17px ${this.FONT}`;
    const brandTag = kinLogo && data.kinName ? `AWAKIN  ×  ${data.kinName.toUpperCase()}` : 'AWAKIN';
    ctx.fillText(brandTag, textX, startY + 28);

    ctx.fillStyle = '#FFFFFF';
    ctx.font = `900 34px ${this.FONT}`;
    ctx.fillText('MI PROGRESO', textX, startY + 66);
    ctx.restore();

    // 5. Fechas overlay simplificadas (solo fecha, abajo a la izquierda de cada celda/fila)
    const rowH = this.HEIGHT / count;
    const singleCols = count === 1 ? 1 : count === 2 ? 2 : count === 3 ? 3 : 2;
    const singleRows = count <= 3 ? 1 : 2;
    const singleCellW = this.WIDTH / singleCols;
    const singleCellH = this.HEIGHT / singleRows;

    for (let i = 0; i < count; i++) {
      const rec = records[i];
      const rowLabel = this.formatDateSpanish(rec.timestamp).toUpperCase();
      const isLatest = i === count - 1;
      ctx.save();
      ctx.font = `800 ${photoView !== 'all' && singleCols === 3 ? 16 : 18}px ${this.FONT}`;
      const labelW = ctx.measureText(rowLabel).width;
      const pillW = labelW + 28;
      const pillH = 36;
      let pillX: number;
      let pillY: number;

      if (photoView !== 'all' && count > 1) {
        const col = singleRows === 1 ? i : i % 2;
        const row = singleRows === 1 ? 0 : Math.floor(i / 2);
        pillX = col * singleCellW + 20;
        pillY = (row + 1) * singleCellH - pillH - 22;
      } else {
        pillX = 24;
        pillY = (i + 1) * rowH - pillH - 22;
      }

      ctx.shadowColor = 'rgba(0, 0, 0, 0.35)';
      ctx.shadowBlur = 12;
      this.roundRect(ctx, pillX, pillY, pillW, pillH, 18);
      ctx.fillStyle = 'rgba(28, 25, 23, 0.65)';
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.strokeStyle = isLatest ? 'rgba(254, 151, 10, 0.85)' : 'rgba(255, 255, 255, 0.25)';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      ctx.fillStyle = isLatest ? '#FDBA74' : '#FFFFFF';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(rowLabel, pillX + pillW / 2, pillY + pillH / 2 + 1);
      ctx.restore();
    }

    // 6. Backdrop posicionable con Logros y Comparación de Medidas (con variaciones de estilo u omitido)
    const overlayStyle: ProgressOverlayStyle = data.omitMetricsBackdrop
      ? 'none'
      : (data.overlayStyle || 'glass');

    if (overlayStyle !== 'none') {
      const cardW = this.WIDTH - 88;
      const cardH = overlayStyle === 'minimal' ? 196 : overlayStyle === 'pills' ? 210 : 228;
      const xRatio = data.metricsBackdropXRatio ?? 0.5;
      const yRatio = data.metricsBackdropYRatio ?? (this.HEIGHT - 122 - cardH - 18) / this.HEIGHT;

      const rawCardX = xRatio * this.WIDTH - cardW / 2;
      const rawCardY = yRatio * this.HEIGHT;
      const cardX = Math.max(20, Math.min(this.WIDTH - cardW - 20, rawCardX));
      const cardY = Math.max(150, Math.min(this.HEIGHT - cardH - 120, rawCardY));

      const isComparison = records.length >= 2;
      const first = records[0];
      const last = records[records.length - 1];

      interface OverlayCell {
        label: string;
        value: string;
        delta?: string;
        deltaGood?: boolean;
      }

      const cells: OverlayCell[] = [];

      if (last?.peso) {
        const lastW = this.convertWeight(last.peso, last.unidad_peso, data.weightUnit);
        let delta: string | undefined;
        let deltaGood = true;
        if (isComparison && first?.peso) {
          const firstW = this.convertWeight(first.peso, first.unidad_peso, data.weightUnit);
          const diff = Number((lastW - firstW).toFixed(1));
          delta = `${diff > 0 ? '+' : ''}${diff} ${data.weightUnit}`;
          deltaGood = diff <= 0;
        }
        cells.push({ label: 'PESO', value: `${lastW.toFixed(1)} ${data.weightUnit}`, delta, deltaGood });
      }

      if (last?.cintura) {
        let delta: string | undefined;
        let deltaGood = true;
        if (isComparison && first?.cintura) {
          const diff = Number((last.cintura - first.cintura).toFixed(1));
          delta = `${diff > 0 ? '+' : ''}${diff} cm`;
          deltaGood = diff <= 0;
        }
        cells.push({ label: 'CINTURA', value: `${last.cintura} cm`, delta, deltaGood });
      }

      if (last?.cadera) {
        let delta: string | undefined;
        if (isComparison && first?.cadera) {
          const diff = Number((last.cadera - first.cadera).toFixed(1));
          delta = `${diff > 0 ? '+' : ''}${diff} cm`;
        }
        cells.push({ label: 'CADERA', value: `${last.cadera} cm`, delta, deltaGood: true });
      }

      if (last?.pecho) {
        let delta: string | undefined;
        if (isComparison && first?.pecho) {
          const diff = Number((last.pecho - first.pecho).toFixed(1));
          delta = `${diff > 0 ? '+' : ''}${diff} cm`;
        }
        cells.push({ label: 'PECHO', value: `${last.pecho} cm`, delta, deltaGood: true });
      }

      if (data.tmbKcal && cells.length < 4) {
        cells.push({ label: 'TMB ACTUAL', value: `${data.tmbKcal} kcal` });
      }

      const titleText = isComparison ? 'LOGROS  •  INICIO VS ACTUAL' : 'MIS MEDIDAS';

      if (cells.length > 0) {
        if (overlayStyle === 'glass') {
          // Estilo 1: Tarjeta Glass translúcida con blur
          const blurPad = 12;
          const sx = Math.max(0, cardX - blurPad);
          const sy = Math.max(0, cardY - blurPad);
          const sw = Math.min(this.WIDTH - sx, cardW + blurPad * 2);
          const sh = Math.min(this.HEIGHT - sy, cardH + blurPad * 2);

          const snap = document.createElement('canvas');
          snap.width = sw;
          snap.height = sh;
          const snapCtx = snap.getContext('2d');
          if (snapCtx) {
            snapCtx.drawImage(ctx.canvas, sx, sy, sw, sh, 0, 0, sw, sh);
            ctx.save();
            this.roundRect(ctx, cardX, cardY, cardW, cardH, 28);
            ctx.clip();
            ctx.filter = 'blur(4px)';
            ctx.drawImage(snap, 0, 0, sw, sh, sx, sy, sw, sh);
            ctx.filter = 'none';
            ctx.fillStyle = 'rgba(12, 10, 9, 0.34)';
            ctx.fillRect(cardX, cardY, cardW, cardH);
            ctx.restore();
          }

          ctx.save();
          this.roundRect(ctx, cardX, cardY, cardW, cardH, 28);
          ctx.strokeStyle = 'rgba(255, 255, 255, 0.32)';
          ctx.lineWidth = 1.5;
          ctx.stroke();
          ctx.restore();

          ctx.save();
          ctx.shadowColor = 'rgba(0, 0, 0, 0.55)';
          ctx.shadowBlur = 8;
          ctx.fillStyle = this.AWAKIN_SUN;
          ctx.font = `900 20px ${this.FONT}`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'alphabetic';
          ctx.fillText(titleText, cardX + cardW / 2, cardY + 42);
          ctx.restore();

          const colWidth = (cardW - 32) / cells.length;
          const startX = cardX + 16;
          const centerY = cardY + 124;

          cells.forEach((cell, idx) => {
            const cx = startX + colWidth * idx + colWidth / 2;
            if (idx > 0) {
              ctx.strokeStyle = 'rgba(255, 255, 255, 0.24)';
              ctx.lineWidth = 1.5;
              ctx.beginPath();
              ctx.moveTo(startX + colWidth * idx, cardY + 70);
              ctx.lineTo(startX + colWidth * idx, cardY + cardH - 24);
              ctx.stroke();
            }

            ctx.save();
            ctx.shadowColor = 'rgba(0, 0, 0, 0.6)';
            ctx.shadowBlur = 8;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'alphabetic';

            ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
            ctx.font = `800 16px ${this.FONT}`;
            ctx.fillText(cell.label, cx, centerY - 30);

            ctx.fillStyle = '#FFFFFF';
            ctx.font = `900 34px ${this.FONT}`;
            ctx.fillText(cell.value, cx, centerY + 12);

            if (cell.delta) {
              ctx.fillStyle = cell.deltaGood ? '#34D399' : '#FBBF24';
              ctx.font = `800 19px ${this.FONT}`;
              ctx.fillText(cell.delta, cx, centerY + 46);
            }
            ctx.restore();
          });
        } else if (overlayStyle === 'minimal') {
          // Estilo 2: Minimalista sin caja (tipografía limpia flotante con acento superior)
          ctx.save();
          ctx.shadowColor = 'rgba(0, 0, 0, 0.85)';
          ctx.shadowBlur = 14;
          ctx.fillStyle = this.AWAKIN_SUN;
          ctx.fillRect(cardX + cardW / 2 - 34, cardY + 6, 68, 4);

          ctx.font = `900 18px ${this.FONT}`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'alphabetic';
          ctx.fillText(titleText, cardX + cardW / 2, cardY + 38);
          ctx.restore();

          const colWidth = cardW / cells.length;
          const centerY = cardY + 114;

          cells.forEach((cell, idx) => {
            const cx = cardX + colWidth * idx + colWidth / 2;
            if (idx > 0) {
              ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)';
              ctx.lineWidth = 1.5;
              ctx.beginPath();
              ctx.moveTo(cardX + colWidth * idx, cardY + 66);
              ctx.lineTo(cardX + colWidth * idx, cardY + cardH - 18);
              ctx.stroke();
            }

            ctx.save();
            ctx.shadowColor = 'rgba(0, 0, 0, 0.9)';
            ctx.shadowBlur = 14;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'alphabetic';

            ctx.fillStyle = 'rgba(255, 255, 255, 0.88)';
            ctx.font = `800 15px ${this.FONT}`;
            ctx.fillText(cell.label, cx, centerY - 28);

            ctx.fillStyle = '#FFFFFF';
            ctx.font = `900 38px ${this.FONT}`;
            ctx.fillText(cell.value, cx, centerY + 14);

            if (cell.delta) {
              ctx.fillStyle = cell.deltaGood ? '#34D399' : '#FBBF24';
              ctx.font = `900 20px ${this.FONT}`;
              ctx.fillText(cell.delta, cx, centerY + 46);
            }
            ctx.restore();
          });
        } else if (overlayStyle === 'pills') {
          // Estilo 3: Cápsulas individuales oscuras por métrica
          ctx.save();
          ctx.shadowColor = 'rgba(0, 0, 0, 0.8)';
          ctx.shadowBlur = 10;
          ctx.fillStyle = '#FFFFFF';
          ctx.font = `900 18px ${this.FONT}`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'alphabetic';
          ctx.fillText(titleText, cardX + cardW / 2, cardY + 26);
          ctx.restore();

          const gap = 14;
          const pillW = (cardW - gap * (cells.length - 1)) / cells.length;
          const pillY = cardY + 46;
          const pillH = cardH - 54;

          cells.forEach((cell, idx) => {
            const px = cardX + idx * (pillW + gap);
            const cx = px + pillW / 2;

            ctx.save();
            ctx.shadowColor = 'rgba(0, 0, 0, 0.45)';
            ctx.shadowBlur = 16;
            this.roundRect(ctx, px, pillY, pillW, pillH, 24);
            ctx.fillStyle = 'rgba(12, 10, 9, 0.72)';
            ctx.fill();
            ctx.shadowBlur = 0;
            ctx.strokeStyle = 'rgba(254, 151, 10, 0.45)';
            ctx.lineWidth = 1.5;
            ctx.stroke();

            ctx.textAlign = 'center';
            ctx.textBaseline = 'alphabetic';

            ctx.fillStyle = '#FDBA74';
            ctx.font = `800 15px ${this.FONT}`;
            ctx.fillText(cell.label, cx, pillY + 38);

            ctx.fillStyle = '#FFFFFF';
            ctx.font = `900 32px ${this.FONT}`;
            ctx.fillText(cell.value, cx, pillY + 86);

            if (cell.delta) {
              const badgeW = Math.min(pillW - 24, 128);
              const badgeH = 30;
              const bx = cx - badgeW / 2;
              const by = pillY + 104;
              this.roundRect(ctx, bx, by, badgeW, badgeH, 15);
              ctx.fillStyle = cell.deltaGood ? 'rgba(16, 185, 129, 0.22)' : 'rgba(245, 158, 11, 0.22)';
              ctx.fill();

              ctx.fillStyle = cell.deltaGood ? '#34D399' : '#FBBF24';
              ctx.font = `800 17px ${this.FONT}`;
              ctx.textBaseline = 'middle';
              ctx.fillText(cell.delta, cx, by + badgeH / 2 + 1);
            }
            ctx.restore();
          });
        } else if (overlayStyle === 'editorial') {
          // Estilo 4: Editorial Pro (barra oscura de alto contraste con acento Awakin Sun)
          ctx.save();
          ctx.shadowColor = 'rgba(0, 0, 0, 0.55)';
          ctx.shadowBlur = 24;
          this.roundRect(ctx, cardX, cardY, cardW, cardH, 22);
          ctx.fillStyle = 'rgba(12, 10, 9, 0.88)';
          ctx.fill();
          ctx.shadowBlur = 0;
          ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
          ctx.lineWidth = 1.5;
          ctx.stroke();

          // Barra de acento superior Awakin Sun
          ctx.save();
          this.roundRect(ctx, cardX, cardY, cardW, cardH, 22);
          ctx.clip();
          ctx.fillStyle = this.AWAKIN_SUN;
          ctx.fillRect(cardX, cardY, cardW, 7);
          ctx.restore();

          ctx.fillStyle = this.AWAKIN_SUN;
          ctx.font = `900 18px ${this.FONT}`;
          ctx.textAlign = 'left';
          ctx.textBaseline = 'alphabetic';
          ctx.fillText(titleText, cardX + 28, cardY + 46);

          ctx.fillStyle = 'rgba(255, 255, 255, 0.45)';
          ctx.font = `800 15px ${this.FONT}`;
          ctx.textAlign = 'right';
          ctx.fillText('AWAKIN PRO', cardX + cardW - 28, cardY + 46);

          // Línea divisora horizontal sutil
          ctx.strokeStyle = 'rgba(255, 255, 255, 0.12)';
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.moveTo(cardX + 24, cardY + 62);
          ctx.lineTo(cardX + cardW - 24, cardY + 62);
          ctx.stroke();

          const colWidth = (cardW - 36) / cells.length;
          const startX = cardX + 18;
          const centerY = cardY + 132;

          cells.forEach((cell, idx) => {
            const cx = startX + colWidth * idx + colWidth / 2;
            if (idx > 0) {
              ctx.strokeStyle = 'rgba(255, 255, 255, 0.12)';
              ctx.lineWidth = 1.5;
              ctx.beginPath();
              ctx.moveTo(startX + colWidth * idx, cardY + 78);
              ctx.lineTo(startX + colWidth * idx, cardY + cardH - 22);
              ctx.stroke();
            }

            ctx.textAlign = 'center';
            ctx.textBaseline = 'alphabetic';

            ctx.fillStyle = 'rgba(255, 255, 255, 0.6)';
            ctx.font = `800 15px ${this.FONT}`;
            ctx.fillText(cell.label, cx, centerY - 28);

            ctx.fillStyle = '#FFFFFF';
            ctx.font = `900 34px ${this.FONT}`;
            ctx.fillText(cell.value, cx, centerY + 14);

            if (cell.delta) {
              ctx.fillStyle = cell.deltaGood ? '#34D399' : '#FBBF24';
              ctx.font = `900 19px ${this.FONT}`;
              ctx.fillText(cell.delta, cx, centerY + 48);
            }
          });
          ctx.restore();
        }
      }
    }

    // 7. Avatar circular del usuario alineado arriba a la derecha (equilibrando el header Awakin × Kin)
    const avatarSize = 68;
    const fStartX = this.WIDTH - 48 - avatarSize;
    const footerCenterY = startY + logoSize / 2;
    const avCenterX = fStartX + avatarSize / 2;

    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.55)';
    ctx.shadowBlur = 12;
    ctx.beginPath();
    ctx.arc(avCenterX, footerCenterY, avatarSize / 2 + 2.5, 0, Math.PI * 2);
    ctx.fillStyle = '#FFFFFF';
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.strokeStyle = this.AWAKIN_SUN;
    ctx.lineWidth = 3;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(avCenterX, footerCenterY, avatarSize / 2, 0, Math.PI * 2);
    ctx.clip();

    if (userAvatar) {
      this.drawImageCover(ctx, userAvatar, fStartX, footerCenterY - avatarSize / 2, avatarSize, avatarSize);
    } else {
      ctx.fillStyle = this.AWAKIN_SUN;
      ctx.fillRect(fStartX, footerCenterY - avatarSize / 2, avatarSize, avatarSize);
      ctx.fillStyle = '#FFFFFF';
      ctx.font = `900 22px ${this.FONT}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText((data.userFullName || data.userName).charAt(0).toUpperCase(), avCenterX, footerCenterY);
    }
    ctx.restore();
  }

  private async safeLoadImage(url: string): Promise<HTMLImageElement | null> {
    if (!url) return null;
    try {
      // Cargar vía fetch CORS -> Blob -> ObjectURL para evitar tainted canvas
      const res = await fetch(url, { mode: 'cors' });
      if (res.ok) {
        const blob = await res.blob();
        const objectUrl = URL.createObjectURL(blob);
        try {
          const img = await this.loadImgElement(objectUrl, false);
          return img;
        } finally {
          URL.revokeObjectURL(objectUrl);
        }
      }
    } catch {
      // Fallback directo si es asset local o CORS estándar
    }

    try {
      return await this.loadImgElement(url, !url.startsWith('/'));
    } catch {
      return null;
    }
  }

  private loadImgElement(src: string, useCrossOrigin: boolean): Promise<HTMLImageElement> {
    return new Promise((resolve, reject) => {
      const img = new Image();
      if (useCrossOrigin) {
        img.crossOrigin = 'anonymous';
      }
      img.onload = () => resolve(img);
      img.onerror = reject;
      img.src = src;
    });
  }

  private convertWeight(val: number, fromUnit: string | undefined, toUnit: 'kg' | 'lb'): number {
    const f = (fromUnit || 'lb').toLowerCase();
    if (f === toUnit) return val;
    return toUnit === 'kg' ? val * 0.453592 : val * 2.20462;
  }

  private formatDateSpanish(timestamp: string): string {
    try {
      const d = new Date(timestamp);
      return d.toLocaleDateString('es-ES', { day: 'numeric', month: 'short', year: 'numeric' });
    } catch {
      return timestamp;
    }
  }

  private formatShortDate(timestamp: string): string {
    try {
      const d = new Date(timestamp);
      return `${d.getDate()}/${d.getMonth() + 1}`;
    } catch {
      return timestamp;
    }
  }
}
