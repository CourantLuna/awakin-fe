import {
  ChangeDetectorRef,
  Component,
  ElementRef,
  ViewChild,
  computed,
  effect,
  inject,
  signal,
  untracked,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import * as htmlToImage from 'html-to-image';
import { firstValueFrom } from 'rxjs';
import { AthleteService } from '../../../../core/services/athlete.service';
import { KinService } from '../../../../core/services/kin.service';
import {
  composeStoryWithBackground,
  fetchImageAsDataUrl,
} from '../../../../core/helpers/image-data-url.helper';
import { IntakeService, FoodWhatsappStoryPayload } from '../../../../core/services/intake.service';
import { translateMealType } from '../food-story-modal/food-story-modal.component';

@Component({
  selector: 'app-food-story-auto-publisher',
  standalone: true,
  imports: [CommonModule],
  template: `
    @if (activePayload(); as meal) {
      <div
        class="fixed top-0 left-0 w-[360px] h-[640px] opacity-[0.001] -z-50 overflow-hidden pointer-events-none select-none"
        aria-hidden="true"
      >
        <div
          #captureRoot
          class="relative w-[360px] h-[640px] overflow-hidden flex items-center justify-center"
          [style.backgroundColor]="useCanvasBg() ? 'transparent' : '#0C0A09'"
        >
          <!-- Fondo: Foto real de la comida o fondo oscuro Awakin -->
          @if (!useCanvasBg()) {
            @if (safeBgPhoto(); as bgUrl) {
              <img
                [src]="bgUrl"
                alt=""
                class="absolute inset-0 w-full h-full object-cover"
              />
              <div class="absolute inset-0 bg-black/25"></div>
              <div class="absolute inset-0 bg-gradient-to-b from-black/45 via-black/15 to-black/65"></div>
            } @else {
              <div class="absolute inset-0 bg-[#0C0A09]">
                <div
                  class="absolute inset-0 bg-[radial-gradient(circle_at_50%_35%,rgba(254,151,10,0.22)_0%,rgba(12,10,9,0.95)_70%)]"
                ></div>
                <div
                  class="absolute inset-0 opacity-[0.04]"
                  style="background-image: radial-gradient(#fff 1px, transparent 1px); background-size: 16px 16px;"
                ></div>
              </div>
            }
          }

          <!-- Overlay: Anillo de Macros (idéntico a Historia de Nutrición) -->
          <div class="relative z-20 w-full px-5">
            <div
              class="w-full rounded-2xl p-3 bg-transparent drop-shadow-[0_2px_12px_rgba(0,0,0,0.95)] space-y-2 text-center text-white"
            >
              <!-- Cabecera de la Comida -->
              <div class="space-y-0.5">
                <div class="flex items-center justify-center gap-1.5">
                  <span
                    class="text-[9px] font-black uppercase tracking-widest text-awakin-sun bg-awakin-sun/15 px-2 py-0.5 rounded-full border border-awakin-sun/30"
                  >
                    {{ formattedMealTitle() }}
                  </span>
                  <span class="text-[9px] font-bold text-stone-300 uppercase tracking-wider">
                    {{ meal.dateFormatted }}
                  </span>
                </div>
                <h4
                  class="text-sm font-black uppercase tracking-tight break-words text-wrap leading-tight mt-1"
                >
                  {{ meal.dishName }}
                </h4>
              </div>

              <!-- SVG Donut Ring Polar -->
              @if (macroDistribution(); as dist) {
                <div class="w-full flex items-center justify-center py-1">
                  <div class="relative w-40 h-40 flex items-center justify-center">
                    <svg viewBox="0 0 128 128" class="w-full h-full -rotate-90 overflow-visible">
                      <circle
                        cx="64"
                        cy="64"
                        r="54"
                        fill="none"
                        stroke="rgba(255,255,255,0.08)"
                        stroke-width="9"
                      />
                      <circle
                        cx="64"
                        cy="64"
                        r="54"
                        fill="none"
                        stroke="#10B981"
                        stroke-width="9"
                        [attr.stroke-dasharray]="dist.pDash + ' ' + dist.circumference"
                        [attr.stroke-dashoffset]="dist.pOffset"
                        stroke-linecap="round"
                        class="drop-shadow-[0_0_6px_rgba(16,185,129,0.5)]"
                      />
                      <circle
                        cx="64"
                        cy="64"
                        r="54"
                        fill="none"
                        stroke="#FE970A"
                        stroke-width="9"
                        [attr.stroke-dasharray]="dist.cDash + ' ' + dist.circumference"
                        [attr.stroke-dashoffset]="dist.cOffset"
                        stroke-linecap="round"
                        class="drop-shadow-[0_0_6px_rgba(254,151,10,0.5)]"
                      />
                      <circle
                        cx="64"
                        cy="64"
                        r="54"
                        fill="none"
                        stroke="#F43F5E"
                        stroke-width="9"
                        [attr.stroke-dasharray]="dist.fDash + ' ' + dist.circumference"
                        [attr.stroke-dashoffset]="dist.fOffset"
                        stroke-linecap="round"
                        class="drop-shadow-[0_0_6px_rgba(244,63,94,0.5)]"
                      />
                    </svg>

                    <div class="absolute inset-0 flex flex-col items-center justify-center text-center">
                      <span class="text-2xl font-black text-white tracking-tight leading-none tabular-nums">
                        {{ roundedKcal() }}
                      </span>
                      <span class="text-[9px] font-black uppercase tracking-widest text-stone-300 mt-0.5">
                        KCAL
                      </span>
                    </div>
                  </div>
                </div>

                <!-- Leyenda de 3 Macros con porcentaje -->
                <div class="grid grid-cols-3 gap-1 pt-1.5 border-t border-white/15 text-center">
                  <div class="flex flex-col items-center">
                    <div class="inline-flex items-center gap-1 text-[9px] font-bold text-stone-300 uppercase">
                      <span class="w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0"></span>
                      <span>Proteína</span>
                    </div>
                    <div class="text-sm font-black text-emerald-400 mt-0.5 tabular-nums">
                      {{ formatMacro(meal.protein) }}g
                      <span class="text-[9px] font-medium text-stone-300">({{ dist.proteinPct }}%)</span>
                    </div>
                  </div>

                  <div class="flex flex-col items-center border-x border-white/15">
                    <div class="inline-flex items-center gap-1 text-[9px] font-bold text-stone-300 uppercase">
                      <span class="w-1.5 h-1.5 rounded-full bg-awakin-sun shrink-0"></span>
                      <span>Carbos</span>
                    </div>
                    <div class="text-sm font-black text-awakin-sun mt-0.5 tabular-nums">
                      {{ formatMacro(meal.carbs) }}g
                      <span class="text-[9px] font-medium text-stone-300">({{ dist.carbsPct }}%)</span>
                    </div>
                  </div>

                  <div class="flex flex-col items-center">
                    <div class="inline-flex items-center gap-1 text-[9px] font-bold text-stone-300 uppercase">
                      <span class="w-1.5 h-1.5 rounded-full bg-rose-500 shrink-0"></span>
                      <span>Grasas</span>
                    </div>
                    <div class="text-sm font-black text-rose-400 mt-0.5 tabular-nums">
                      {{ formatMacro(meal.fat) }}g
                      <span class="text-[9px] font-medium text-stone-300">({{ dist.fatPct }}%)</span>
                    </div>
                  </div>
                </div>
              }

              <!-- Branding Footer (Awakin Intake + Kin + Atleta) -->
              <div class="pt-2 mt-2 border-t border-white/15 flex items-center justify-between text-left">
                <div class="flex items-center gap-1.5">
                  @if (safeIntakeIcon(); as intakeIcon) {
                    <img [src]="intakeIcon" alt="Awakin Intake" class="w-4 h-4 object-contain shrink-0" />
                  }
                  @if (kinTeam(); as kin) {
                    <span class="text-[9px] text-stone-400 font-bold">×</span>
                    @if (safeKinLogo(); as kinLogo) {
                      <img [src]="kinLogo" [alt]="kin.team_name || 'Tribu'" class="h-4 object-contain shrink-0" />
                    }
                    <span class="text-[8px] font-black uppercase tracking-wider text-awakin-sun truncate max-w-[85px]">
                      {{ kin.team_name || 'Tribu' }}
                    </span>
                  }
                </div>

                <div class="flex items-center gap-1.5 min-w-0 shrink-0">
                  @if (safeAthleteAvatar(); as avatarUrl) {
                    <img
                      [src]="avatarUrl"
                      [alt]="athleteDisplayName()"
                      class="w-5 h-5 rounded-full object-cover border border-white/30 shrink-0"
                    />
                  } @else {
                    <div
                      class="w-5 h-5 rounded-full bg-awakin-sun/25 border border-awakin-sun/50 text-awakin-sun flex items-center justify-center text-[8px] font-black shrink-0"
                    >
                      {{ athleteInitials() }}
                    </div>
                  }
                  <div class="flex flex-col text-left min-w-0">
                    <span class="text-[9px] font-black text-white leading-tight truncate max-w-[110px]">
                      {{ athleteDisplayName() }}
                    </span>
                    <span class="text-[8px] font-bold text-stone-300 leading-tight truncate max-w-[110px]">
                      {{ athleteHandle() }}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    }
  `,
})
export class FoodStoryAutoPublisherComponent {
  @ViewChild('captureRoot') captureRoot?: ElementRef<HTMLElement>;

  private intakeService = inject(IntakeService);
  private athleteService = inject(AthleteService);
  private kinService = inject(KinService);
  private cdr = inject(ChangeDetectorRef);

  activePayload = signal<FoodWhatsappStoryPayload | null>(null);
  useCanvasBg = signal<boolean>(false);
  safeBgPhoto = signal<string | null>(null);
  safeAthleteAvatar = signal<string | null>(null);
  safeKinLogo = signal<string | null>(null);
  safeIntakeIcon = signal<string | null>('/icons/intake-active.png');

  private publishedKeys = new Set<string>();
  private isPublishing = false;

  currentAthlete = computed(() => this.athleteService.currentAthlete());
  kinTeam = computed(() => this.currentAthlete()?.kin || null);

  formattedMealTitle = computed(() => translateMealType(this.activePayload()?.mealTitle));

  roundedKcal = computed(() => Math.round(Number(this.activePayload()?.kcal || 0)));

  athleteDisplayName = computed(() => {
    const payloadName = this.activePayload()?.athleteName?.trim();
    const ath = this.currentAthlete();
    const fullName = `${ath?.first_name || ''} ${ath?.last_name || ''}`.trim();
    if (fullName) return fullName;
    if (payloadName) return payloadName;
    if (ath?.username) return `@${ath.username}`;
    return 'Atleta Awakin';
  });

  athleteHandle = computed(() => {
    const ath = this.currentAthlete();
    if (ath?.username) return `@${ath.username}`;
    return '@awakin.athlete';
  });

  athleteInitials = computed(() => {
    const name = this.athleteDisplayName().replace(/^@/, '').trim();
    const parts = name.split(/\s+/).filter(Boolean);
    if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
    return (parts[0]?.slice(0, 2) || 'AW').toUpperCase();
  });

  macroDistribution = computed(() => {
    const d = this.activePayload();
    const p = Math.max(0, Number(d?.protein || 0));
    const c = Math.max(0, Number(d?.carbs || 0));
    const f = Math.max(0, Number(d?.fat || 0));

    const pKcal = p * 4;
    const cKcal = c * 4;
    const fKcal = f * 9;
    const totalCal = pKcal + cKcal + fKcal;

    const C = 339.292;
    if (totalCal <= 0) {
      return {
        proteinPct: 33,
        carbsPct: 34,
        fatPct: 33,
        circumference: C,
        pDash: 111.96,
        cDash: 115.35,
        fDash: 111.96,
        pOffset: 0,
        cOffset: -111.96,
        fOffset: -227.31,
      };
    }

    const proteinPct = Math.round((pKcal / totalCal) * 100);
    const carbsPct = Math.round((cKcal / totalCal) * 100);
    const fatPct = Math.max(0, 100 - proteinPct - carbsPct);

    const pDash = (proteinPct / 100) * C;
    const cDash = (carbsPct / 100) * C;
    const fDash = (fatPct / 100) * C;

    return {
      proteinPct,
      carbsPct,
      fatPct,
      circumference: C,
      pDash,
      cDash,
      fDash,
      pOffset: 0,
      cOffset: -pDash,
      fOffset: -(pDash + cDash),
    };
  });

  constructor() {
    effect(() => {
      const pending = this.intakeService.pendingWhatsappMealStory();
      if (!pending) return;

      untracked(() => {
        this.intakeService.pendingWhatsappMealStory.set(null);
        if (!pending.recordId || this.publishedKeys.has(pending.recordId)) return;
        void this.publishMealStory(pending);
      });
    });
  }

  formatMacro(val?: number | null): string {
    const n = Number(val || 0);
    const rounded = Math.round(n * 10) / 10;
    return Number.isInteger(rounded) ? String(rounded) : String(rounded);
  }

  private async publishMealStory(payload: FoodWhatsappStoryPayload): Promise<void> {
    if (this.isPublishing) {
      // Pequeña espera si otra comida está renderizando
      await new Promise((r) => setTimeout(r, 1200));
    }
    this.isPublishing = true;
    this.publishedKeys.add(payload.recordId);

    try {
      const ath = this.currentAthlete();
      const [primaryBg, fallbackBg, avatarDataUrl, kinLogoDataUrl, intakeIconDataUrl] = await Promise.all([
        payload.photoUrl ? this.toDataUrl(payload.photoUrl) : Promise.resolve(null),
        payload.fallbackPhotoUrl && payload.fallbackPhotoUrl !== payload.photoUrl
          ? this.toDataUrl(payload.fallbackPhotoUrl)
          : Promise.resolve(null),
        ath?.profile_image_url ? this.toDataUrl(ath.profile_image_url) : Promise.resolve(null),
        ath?.kin?.team_logo_url ? this.toDataUrl(ath.kin.team_logo_url) : Promise.resolve(null),
        this.toDataUrl('/icons/intake-active.png'),
      ]);

      const resolvedBg = primaryBg || fallbackBg || null;
      this.useCanvasBg.set(!!resolvedBg);
      this.safeBgPhoto.set(null);
      this.safeAthleteAvatar.set(avatarDataUrl || null);
      this.safeKinLogo.set(kinLogoDataUrl || null);
      this.safeIntakeIcon.set(intakeIconDataUrl || '/icons/intake-active.png');
      this.activePayload.set(payload);

      this.cdr.detectChanges();
      await this.waitForRenderAndImages();

      const el = this.captureRoot?.nativeElement;
      if (!el) return;

      let dataUrl: string | null = null;

      if (resolvedBg) {
        const overlayOptions = {
          quality: 0.92,
          pixelRatio: 2,
          cacheBust: false,
        };

        // Primer pase de calentamiento (evita imágenes en blanco en Safari/WebKit y Chromium móvil)
        try {
          await htmlToImage.toPng(el, overlayOptions);
        } catch { }
        await new Promise((r) => setTimeout(r, 120));

        const overlayDataUrl = await htmlToImage.toPng(el, overlayOptions);
        dataUrl = await composeStoryWithBackground({
          bgSource: resolvedBg,
          overlayDataUrl,
          width: 720,
          height: 1280,
          scrimAlpha: 0.25,
          gradientTopAlpha: 0.45,
          gradientMidAlpha: 0.15,
          gradientBottomAlpha: 0.65,
        });
      }

      if (!dataUrl) {
        this.useCanvasBg.set(false);
        this.safeBgPhoto.set(resolvedBg);
        this.cdr.detectChanges();
        await this.waitForRenderAndImages();

        const renderOptions = {
          quality: 0.92,
          pixelRatio: 2,
          cacheBust: false,
          backgroundColor: '#0C0A09',
        };

        try {
          await htmlToImage.toPng(el, renderOptions);
        } catch { }
        await new Promise((r) => setTimeout(r, 120));

        dataUrl = await htmlToImage.toPng(el, renderOptions);
      }

      const athleteName = this.athleteDisplayName();
      const mealType = this.formattedMealTitle();
      const dishName = payload.dishName || mealType;
      const kcal = Math.round(Number(payload.kcal || 0));
      const pStr = this.formatMacro(payload.protein);
      const cStr = this.formatMacro(payload.carbs);
      const fStr = this.formatMacro(payload.fat);

      const caption = [
        `🍽️ *${athleteName}* ha registrado su *${mealType}*!`,
        '',
        `*${dishName}* · ${mealType}`,
        `🔥 *${kcal} kcal*`,
        `🥩 Proteína: ${pStr}g · 🍚 Carbos: ${cStr}g · 🥑 Grasas: ${fStr}g`,
        '',
        'Únete a la tribu en Awakin ✨',
      ].join('\n');

      await firstValueFrom(
        this.kinService.notifyMealWhatsapp({
          image_base64: dataUrl,
          caption,
          record_id: payload.recordId,
          athlete_name: athleteName,
          meal_type: mealType,
          dish_name: dishName,
          kcal,
          protein: payload.protein,
          carbs: payload.carbs,
          fat: payload.fat,
          send_to_group: payload.sendToWhatsappGroup !== false,
        })
      );
    } catch (err) {
      console.warn('[FoodStoryAutoPublisher] Error enviando comida a WhatsApp:', err);
    } finally {
      this.activePayload.set(null);
      this.useCanvasBg.set(false);
      this.safeBgPhoto.set(null);
      this.isPublishing = false;
    }
  }

  private async waitForRenderAndImages(): Promise<void> {
    await new Promise((r) => setTimeout(r, 250));
    const el = this.captureRoot?.nativeElement;
    if (el) {
      const imgs = Array.from(el.querySelectorAll('img'));
      await Promise.all(
        imgs.map(async (img) => {
          if (!img.complete || img.naturalWidth === 0) {
            await new Promise<void>((resolve) => {
              const done = () => resolve();
              img.addEventListener('load', done, { once: true });
              img.addEventListener('error', done, { once: true });
              setTimeout(done, 3500);
            });
          }
          if (typeof img.decode === 'function') {
            try {
              await img.decode();
            } catch { }
          }
        })
      );
    }
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  }

  private async toDataUrl(url: string): Promise<string | null> {
    if (!url) return null;
    if (url.startsWith('data:')) return url;

    // 1. Blob URL o ruta relativa local: fetch sin mode:'cors'
    if (url.startsWith('blob:') || url.startsWith('/')) {
      try {
        const res = await fetch(url);
        if (res.ok) {
          const blob = await res.blob();
          const dataUrl = await this.blobToDataUrl(blob);
          if (dataUrl) return dataUrl;
        }
      } catch { }
      return null;
    }

    // 2. URL remota HTTP(S): usar helper compartido con fallback a `/system/image-proxy`
    const proxiedDataUrl = await fetchImageAsDataUrl(url);
    if (proxiedDataUrl) return proxiedDataUrl;

    try {
      const canvasUrl = await this.imageUrlToCanvasDataUrl(url);
      if (canvasUrl) return canvasUrl;
    } catch { }

    return null;
  }

  private blobToDataUrl(blob: Blob): Promise<string | null> {
    return new Promise<string | null>((resolve) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve((reader.result as string) || null);
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(blob);
    });
  }

  private imageUrlToCanvasDataUrl(url: string): Promise<string | null> {
    return new Promise<string | null>((resolve) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      const timer = setTimeout(() => resolve(null), 4000);
      img.onload = () => {
        clearTimeout(timer);
        try {
          const canvas = document.createElement('canvas');
          canvas.width = img.naturalWidth || 720;
          canvas.height = img.naturalHeight || 720;
          const ctx = canvas.getContext('2d');
          if (!ctx) return resolve(null);
          ctx.drawImage(img, 0, 0);
          resolve(canvas.toDataURL('image/png'));
        } catch {
          resolve(null);
        }
      };
      img.onerror = () => {
        clearTimeout(timer);
        resolve(null);
      };
      img.src = url;
    });
  }
}
