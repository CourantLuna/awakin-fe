import { Component, computed, effect, input, output, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ProgressMetricRecord } from '../../../../core/services/athlete.service';
import {
  ProgressAspectRatio,
  ProgressCellTransform,
  ProgressOverlayStyle,
  ProgressPhotoView,
} from '../../services/chart-image-export.service';

export interface ProgressPreviewMetricCell {
  label: string;
  value: string;
  delta?: string;
  deltaGood?: boolean;
}

export interface ProgressPreviewMetricsData {
  title: string;
  cells: ProgressPreviewMetricCell[];
}

interface InteractiveCellItem {
  key: string;
  url: string | null;
  label: string;
  datePill: string | null;
  isLatest: boolean;
  col: number;
  row: number;
}

const DEFAULT_TRANSFORM: ProgressCellTransform = {
  offsetX: 0,
  offsetY: 0,
  scale: 1,
  flipX: false,
  flipY: false,
};

@Component({
  selector: 'app-progress-story-preview',
  standalone: true,
  imports: [CommonModule],
  host: { class: 'block w-full' },
  template: `
    <div class="w-full flex items-center justify-center gap-2">
      <div
        #previewFrame
        class="relative flex-1 min-w-0 rounded-2xl overflow-hidden border border-stone-200 shadow-2xl bg-stone-950 select-none transition-all duration-200"
        [ngClass]="frameAspectClass()"
      >
      @if (isBusy()) {
        <div class="absolute inset-0 bg-black/55 backdrop-blur-xs flex items-center justify-center z-40">
          <i class="pi pi-spin pi-spinner text-amber-400 text-2xl"></i>
        </div>
      }

      @if (isInteractiveFullBleed()) {
        <!-- GRID INTERACTIVO 60FPS (IG LAYOUT) -->
        <div
          class="absolute inset-0 grid"
          [style.gridTemplateColumns]="'repeat(' + gridDims().cols + ', minmax(0, 1fr))'"
          [style.gridTemplateRows]="'repeat(' + gridDims().rows + ', minmax(0, 1fr))'"
        >
          @for (cell of interactiveCells(); track cell.key) {
            @let t = getCellTransform(cell.key);
            @let isSelected = selectedCellKey() === cell.key;
            <div
              #cellEl
              (pointerdown)="onCellPointerDown($event, cell.key, cellEl)"
              (pointermove)="onCellPointerMove($event, cell.key, cellEl)"
              (pointerup)="onCellPointerUp($event, cell.key, cellEl)"
              (pointercancel)="onCellPointerUp($event, cell.key, cellEl)"
              (lostpointercapture)="onCellLostPointerCapture($event, cell.key)"
              (wheel)="onCellWheel($event, cell.key)"
              style="touch-action: none;"
              class="relative w-full h-full overflow-hidden bg-stone-900 cursor-grab active:cursor-grabbing"
              [ngClass]="{
                'border-r border-white/25': photoView() !== 'all' && cell.col < gridDims().cols - 1,
                'border-b border-white/25': photoView() !== 'all' && cell.row < gridDims().rows - 1
              }"
            >
              @if (cell.url) {
                <img
                  [src]="cell.url"
                  [alt]="cell.label"
                  draggable="false"
                  (load)="onCellImageLoad($event, cell.key, cellEl)"
                  class="absolute left-1/2 top-1/2 max-w-none max-h-none pointer-events-none select-none will-change-transform"
                  [ngClass]="isImageWiderThanCell(cell.key) ? 'h-full w-auto' : 'w-full h-auto'"
                  [style.transform]="buildCssTransform(t)"
                />
              } @else {
                <div class="w-full h-full flex flex-col items-center justify-center text-white/35 text-[10px] font-bold">
                  <span>Sin foto</span>
                  <span class="text-[8px] uppercase">{{ cell.label }}</span>
                </div>
              }

              @if (isSelected && interactiveCells().length > 1) {
                <div class="absolute inset-0 ring-2 ring-inset ring-amber-400/90 pointer-events-none z-10"></div>
              }

              @if (cell.datePill && photoView() !== 'all' && sortedRecords().length > 1) {
                <div
                  class="absolute bottom-2 left-2 z-20 pointer-events-none px-1.5 py-0.5 rounded-full bg-stone-900/70 backdrop-blur-xs border text-[6.5px] font-black uppercase tracking-wider whitespace-nowrap"
                  [ngClass]="cell.isLatest ? 'border-amber-400/80 text-amber-300' : 'border-white/25 text-white'"
                >
                  {{ cell.datePill }}
                </div>
              }
            </div>
          }
        </div>

        <!-- SCRIMS SUPERIOR E INFERIOR -->
        <div class="absolute inset-x-0 top-0 h-[13%] bg-gradient-to-b from-black/65 via-black/25 to-transparent pointer-events-none z-10"></div>
        <div class="absolute inset-x-0 bottom-0 h-[29%] bg-gradient-to-t from-black/80 via-black/40 to-transparent pointer-events-none z-10"></div>

        <!-- OVERLAY HEADER: AWAKIN × KIN + MI PROGRESO -->
        <div class="absolute top-2.5 left-3 z-20 flex items-center gap-2 pointer-events-none">
          <div class="relative w-7 h-7 shrink-0">
            <img src="/icons/awakin-isotipo.png" alt="Awakin" class="w-full h-full object-contain drop-shadow" />
            @if (kinLogoUrl(); as kLogo) {
              <img [src]="kLogo" alt="Kin" class="w-4 h-4 object-contain absolute -bottom-1 -right-1 drop-shadow" />
            }
          </div>
          <div class="leading-none drop-shadow">
            <div class="text-[6.5px] font-black uppercase tracking-widest text-amber-400">
              {{ kinLogoUrl() && kinName() ? 'AWAKIN × ' + kinName() : 'AWAKIN' }}
            </div>
            <div class="text-[11px] font-black uppercase text-white tracking-tight mt-0.5">
              MI PROGRESO
            </div>
          </div>
        </div>

        <!-- FECHAS OVERLAY EN MODO TODAS O 1 SOLO REGISTRO (ABAJO A LA IZQUIERDA DE CADA FILA) -->
        @if (photoView() === 'all' || sortedRecords().length === 1) {
          @for (rec of sortedRecords(); track rec.id; let i = $index) {
            <div
              class="absolute left-2 z-20 pointer-events-none px-1.5 py-0.5 rounded-full bg-stone-900/65 backdrop-blur-xs border text-[6.5px] font-black uppercase tracking-wider whitespace-nowrap"
              [style.bottom.%]="((sortedRecords().length - 1 - i) / sortedRecords().length) * 100 + 2"
              [ngClass]="i === sortedRecords().length - 1 ? 'border-amber-400/80 text-amber-300' : 'border-white/25 text-white'"
            >
              {{ formatRowDateLabel(rec.timestamp, i, sortedRecords().length) }}
            </div>
          }
        }

        <!-- BACKDROP ARRASTRABLE DE LOGROS / MEDIDAS (CON VARIACIONES U OMITIDO) -->
        @if (overlayStyle() !== 'none' && metrics().cells.length > 0) {
          <div
            (pointerdown)="onBackdropPointerDown($event, previewFrame)"
            (pointermove)="onBackdropPointerMove($event)"
            (pointerup)="onBackdropPointerUp($event)"
            (pointercancel)="onBackdropPointerUp($event)"
            [style.left.%]="backdropPos().xRatio * 100"
            [style.top.%]="backdropPos().yRatio * 100"
            style="transform: translateX(-50%); touch-action: none;"
            class="absolute z-20 w-[91.8%] cursor-grab active:cursor-grabbing transition-colors"
            [ngClass]="{
              'rounded-xl px-2 py-2 bg-stone-950/35 backdrop-blur-xs border border-white/30 shadow-md': overlayStyle() === 'glass',
              'px-1 py-1.5': overlayStyle() === 'minimal' || overlayStyle() === 'pills',
              'rounded-xl px-2.5 py-2 bg-stone-950/88 border border-white/15 border-t-[3px] border-t-amber-500 shadow-xl': overlayStyle() === 'editorial',
              'ring-2 ring-amber-400 rounded-xl': isDraggingBackdrop()
            }"
          >
            @if (overlayStyle() === 'glass') {
              <div class="flex items-center justify-center gap-1 mb-1 drop-shadow-xs">
                <i class="pi pi-arrows-alt text-[7px] text-white/75"></i>
                <span class="text-[6.5px] font-black uppercase tracking-wider text-amber-400">
                  {{ metrics().title }}
                </span>
              </div>
              <div
                class="grid gap-1 text-center drop-shadow-xs"
                [style.gridTemplateColumns]="'repeat(' + metrics().cells.length + ', minmax(0, 1fr))'"
              >
                @for (cell of metrics().cells; track cell.label; let idx = $index) {
                  <div
                    class="flex flex-col items-center justify-center px-0.5"
                    [class.border-l]="idx > 0"
                    [class.border-white/25]="idx > 0"
                  >
                    <span class="text-[5.5px] font-extrabold text-white/85 uppercase leading-tight">{{ cell.label }}</span>
                    <span class="text-[9px] font-black text-white leading-tight mt-0.5">{{ cell.value }}</span>
                    @if (cell.delta) {
                      <span
                        class="text-[6px] font-extrabold leading-tight"
                        [ngClass]="cell.deltaGood ? 'text-emerald-400' : 'text-amber-300'"
                      >
                        {{ cell.delta }}
                      </span>
                    }
                  </div>
                }
              </div>
            } @else if (overlayStyle() === 'minimal') {
              <div class="flex flex-col items-center mb-1.5 drop-shadow-[0_1px_4px_rgba(0,0,0,0.95)]">
                <div class="w-6 h-0.5 rounded-full bg-amber-400 mb-1"></div>
                <span class="text-[6px] font-black uppercase tracking-widest text-amber-400">
                  {{ metrics().title }}
                </span>
              </div>
              <div
                class="grid gap-1 text-center drop-shadow-[0_1px_5px_rgba(0,0,0,0.95)]"
                [style.gridTemplateColumns]="'repeat(' + metrics().cells.length + ', minmax(0, 1fr))'"
              >
                @for (cell of metrics().cells; track cell.label; let idx = $index) {
                  <div
                    class="flex flex-col items-center justify-center px-0.5"
                    [class.border-l]="idx > 0"
                    [class.border-white/35]="idx > 0"
                  >
                    <span class="text-[5.5px] font-extrabold text-white/90 uppercase leading-tight">{{ cell.label }}</span>
                    <span class="text-[10px] font-black text-white leading-tight mt-0.5">{{ cell.value }}</span>
                    @if (cell.delta) {
                      <span
                        class="text-[6.5px] font-black leading-tight"
                        [ngClass]="cell.deltaGood ? 'text-emerald-400' : 'text-amber-300'"
                      >
                        {{ cell.delta }}
                      </span>
                    }
                  </div>
                }
              </div>
            } @else if (overlayStyle() === 'pills') {
              <div class="flex items-center justify-center gap-1 mb-1 drop-shadow-[0_1px_4px_rgba(0,0,0,0.9)]">
                <span class="text-[6px] font-black uppercase tracking-widest text-white">
                  {{ metrics().title }}
                </span>
              </div>
              <div
                class="grid gap-1.5 text-center"
                [style.gridTemplateColumns]="'repeat(' + metrics().cells.length + ', minmax(0, 1fr))'"
              >
                @for (cell of metrics().cells; track cell.label) {
                  <div class="flex flex-col items-center justify-center py-1.5 px-1 rounded-xl bg-stone-950/75 backdrop-blur-xs border border-amber-400/45 shadow-md">
                    <span class="text-[5px] font-extrabold text-amber-300 uppercase leading-tight">{{ cell.label }}</span>
                    <span class="text-[8.5px] font-black text-white leading-tight mt-0.5">{{ cell.value }}</span>
                    @if (cell.delta) {
                      <span
                        class="mt-0.5 px-1.5 py-0.5 rounded-full text-[5.5px] font-black leading-none"
                        [ngClass]="cell.deltaGood ? 'bg-emerald-500/20 text-emerald-300' : 'bg-amber-500/20 text-amber-300'"
                      >
                        {{ cell.delta }}
                      </span>
                    }
                  </div>
                }
              </div>
            } @else if (overlayStyle() === 'editorial') {
              <div class="flex items-center justify-between pb-1 mb-1.5 border-b border-white/15">
                <span class="text-[6px] font-black uppercase tracking-wider text-amber-400">
                  {{ metrics().title }}
                </span>
                <span class="text-[5px] font-extrabold uppercase tracking-widest text-white/45">
                  AWAKIN PRO
                </span>
              </div>
              <div
                class="grid gap-1 text-center"
                [style.gridTemplateColumns]="'repeat(' + metrics().cells.length + ', minmax(0, 1fr))'"
              >
                @for (cell of metrics().cells; track cell.label; let idx = $index) {
                  <div
                    class="flex flex-col items-center justify-center px-0.5"
                    [class.border-l]="idx > 0"
                    [class.border-white/15]="idx > 0"
                  >
                    <span class="text-[5px] font-extrabold text-white/60 uppercase leading-tight">{{ cell.label }}</span>
                    <span class="text-[9px] font-black text-white leading-tight mt-0.5">{{ cell.value }}</span>
                    @if (cell.delta) {
                      <span
                        class="text-[6px] font-black leading-tight"
                        [ngClass]="cell.deltaGood ? 'text-emerald-400' : 'text-amber-300'"
                      >
                        {{ cell.delta }}
                      </span>
                    }
                  </div>
                }
              </div>
            }
          </div>
        }

        <!-- AVATAR OVERLAY: ALINEADO ARRIBA A LA DERECHA -->
        <div class="absolute top-2.5 right-3 z-20 pointer-events-none drop-shadow">
          @if (userImageUrl(); as avatar) {
            <img [src]="avatar" alt="" class="w-6 h-6 rounded-full object-cover border border-amber-400/90 shadow-md" />
          } @else {
            <div class="w-6 h-6 rounded-full bg-amber-500 border border-white/80 flex items-center justify-center text-[9px] font-black text-white shadow-md">
              {{ (userName() || 'A').charAt(0).toUpperCase() }}
            </div>
          }
        </div>
      } @else {
        <!-- MODO TARJETAS O SOLO GRÁFICOS (IMAGEN CANVAS) -->
        @if (generatedImageUrl(); as imgUrl) {
          <img
            [src]="imgUrl"
            alt="Vista previa 9:16"
            class="w-full h-full object-contain block pointer-events-none bg-white"
          />
        }
      }
      </div>

      <!-- TOOLBOX EXTERNO A LA DERECHA (ESTILO HISTORIA DE NUTRICIÓN) -->
      <div
        (pointerdown)="$event.stopPropagation()"
        (click)="$event.stopPropagation()"
        class="relative shrink-0 z-30 flex flex-col items-center gap-1.5 py-2 px-1.5 rounded-full bg-stone-900/90 backdrop-blur-md border border-stone-700/60 shadow-xl"
      >
        <!-- 0. Selector de Proporción (9:16 / 3:4 / 4:5 / 1:1) -->
        <button
          type="button"
          (click)="toggleAspectMenu()"
          title="Cambiar proporción (9:16, 3:4, 4:5, 1:1)"
          class="w-8 h-8 rounded-full flex items-center justify-center text-[8px] font-black tracking-tighter transition-all cursor-pointer active:scale-90"
          [ngClass]="isAspectMenuOpen() || aspectRatio() !== '9:16' ? 'bg-amber-500 text-stone-950 shadow-xs' : 'bg-white/10 text-white hover:bg-white/20'"
        >
          {{ aspectRatio() }}
        </button>

        @if (includePhotos()) {
          <!-- 1. Cambiar Diseño: IG Layout / Tarjetas -->
          <button
            type="button"
            (click)="toggleLayout()"
            [title]="collageLayout() === 'fullbleed' ? 'Cambiar a Tarjetas' : 'Cambiar a IG Layout'"
            class="w-8 h-8 rounded-full flex items-center justify-center transition-all cursor-pointer active:scale-90"
            [ngClass]="collageLayout() === 'fullbleed' ? 'bg-amber-500 text-stone-950 shadow-xs' : 'bg-white/10 text-white hover:bg-white/20'"
          >
            <i class="pi text-xs" [ngClass]="collageLayout() === 'fullbleed' ? 'pi-th-large' : 'pi-images'"></i>
          </button>

          <!-- 2. Selector de Ángulo (Todas / Frontal / Lateral / Trasera) -->
          <button
            type="button"
            (click)="toggleAngleMenu()"
            title="Vista de fotos (Todas, Frontal, Lateral, Trasera)"
            class="w-8 h-8 rounded-full flex items-center justify-center transition-all cursor-pointer active:scale-90"
            [ngClass]="isAngleMenuOpen() || photoView() !== 'all' ? 'bg-amber-500 text-stone-950 shadow-xs' : 'bg-white/10 text-white hover:bg-white/20'"
          >
            <i class="pi pi-eye text-xs"></i>
          </button>

          @if (isInteractiveFullBleed()) {
            <!-- 2b. Estilo de Gráfico Overlay (Glass / Minimal / Cápsulas / Editorial / Omitir) -->
            <button
              type="button"
              (click)="toggleOverlayMenu()"
              title="Estilo de gráfico overlay (o quitar)"
              class="w-8 h-8 rounded-full flex items-center justify-center transition-all cursor-pointer active:scale-90"
              [ngClass]="isOverlayMenuOpen() || overlayStyle() !== 'glass' ? 'bg-amber-500 text-stone-950 shadow-xs' : 'bg-white/10 text-white hover:bg-white/20'"
            >
              <i class="pi text-xs" [ngClass]="overlayStyle() === 'none' ? 'pi-eye-slash' : 'pi-chart-bar'"></i>
            </button>

            <div class="w-4 h-px bg-white/15 my-0.5"></div>

            <!-- 3. Zoom + -->
            <button
              type="button"
              (click)="adjustSelectedZoom(0.15)"
              title="Acercar foto seleccionada"
              class="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center transition-all cursor-pointer active:scale-90"
            >
              <i class="pi pi-search-plus text-xs"></i>
            </button>

            <!-- 4. Zoom - -->
            <button
              type="button"
              (click)="adjustSelectedZoom(-0.15)"
              title="Alejar foto seleccionada"
              class="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center transition-all cursor-pointer active:scale-90"
            >
              <i class="pi pi-search-minus text-xs"></i>
            </button>

            <!-- 5. Voltear Horizontal (Espejo H) -->
            <button
              type="button"
              (click)="flipSelected('x')"
              title="Girar horizontalmente (Espejo)"
              class="w-8 h-8 rounded-full flex items-center justify-center transition-all cursor-pointer active:scale-90"
              [ngClass]="selectedCellTransform().flipX ? 'bg-amber-500 text-stone-950 shadow-xs' : 'bg-white/10 text-white hover:bg-white/20'"
            >
              <i class="pi pi-arrows-h text-xs"></i>
            </button>

            <!-- 6. Voltear Vertical (Espejo V) -->
            <button
              type="button"
              (click)="flipSelected('y')"
              title="Girar verticalmente"
              class="w-8 h-8 rounded-full flex items-center justify-center transition-all cursor-pointer active:scale-90"
              [ngClass]="selectedCellTransform().flipY ? 'bg-amber-500 text-stone-950 shadow-xs' : 'bg-white/10 text-white hover:bg-white/20'"
            >
              <i class="pi pi-arrows-v text-xs"></i>
            </button>

            <!-- 7. Restablecer encuadre y centrar tarjeta -->
            <button
              type="button"
              (click)="resetSelectedAndBackdrop()"
              title="Restablecer foto y centrar medidas"
              class="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center transition-all cursor-pointer active:scale-90"
            >
              <i class="pi pi-refresh text-xs"></i>
            </button>
          }
        }
      <!-- POPOVER COMPACTO DE PROPORCIÓN -->
      @if (isAspectMenuOpen()) {
        <div
          (pointerdown)="$event.stopPropagation()"
          (click)="$event.stopPropagation()"
          class="absolute right-full mr-2 top-1/2 -translate-y-1/2 z-40 bg-stone-950/95 backdrop-blur-md border border-white/15 rounded-2xl p-1.5 shadow-2xl flex flex-col gap-1 min-w-[116px]"
        >
          @for (opt of aspectOptions; track opt.key) {
            <button
              type="button"
              (click)="selectAspectRatio(opt.key)"
              class="px-3 py-1.5 rounded-xl text-[10px] font-black uppercase tracking-wider flex items-center justify-between gap-2 transition-all cursor-pointer"
              [ngClass]="aspectRatio() === opt.key ? 'bg-amber-500 text-stone-950' : 'text-stone-200 hover:bg-white/10'"
            >
              <span>{{ opt.key }}</span>
              <span class="text-[8px] font-bold opacity-80">{{ opt.hint }}</span>
            </button>
          }
        </div>
      }

      <!-- POPOVER COMPACTO DE ESTILO DE OVERLAY -->
      @if (isInteractiveFullBleed() && isOverlayMenuOpen()) {
        <div
          (pointerdown)="$event.stopPropagation()"
          (click)="$event.stopPropagation()"
          class="absolute right-full mr-2 top-1/2 -translate-y-1/2 z-40 bg-stone-950/95 backdrop-blur-md border border-white/15 rounded-2xl p-1.5 shadow-2xl flex flex-col gap-1 min-w-[130px]"
        >
          @for (opt of overlayOptions; track opt.key) {
            <button
              type="button"
              (click)="selectOverlayStyle(opt.key)"
              class="px-3 py-1.5 rounded-xl text-[10px] font-black uppercase tracking-wider flex items-center justify-between gap-2 transition-all cursor-pointer"
              [ngClass]="overlayStyle() === opt.key ? 'bg-amber-500 text-stone-950' : 'text-stone-200 hover:bg-white/10'"
            >
              <span>{{ opt.label }}</span>
              <span class="text-[8px] font-bold opacity-80">{{ opt.hint }}</span>
            </button>
          }
        </div>
      }

      <!-- POPOVER COMPACTO DE ÁNGULO DE FOTOS -->
      @if (includePhotos() && isAngleMenuOpen()) {
        <div
          (pointerdown)="$event.stopPropagation()"
          (click)="$event.stopPropagation()"
          class="absolute right-full mr-2 top-1/2 -translate-y-1/2 z-40 bg-stone-950/95 backdrop-blur-md border border-white/15 rounded-2xl p-1.5 shadow-2xl flex flex-col gap-1 min-w-[100px]"
        >
          @for (opt of angleOptions; track opt.key) {
            <button
              type="button"
              (click)="selectAngle(opt.key)"
              class="px-3 py-1.5 rounded-xl text-[10px] font-black uppercase tracking-wider text-left transition-all cursor-pointer"
              [ngClass]="photoView() === opt.key ? 'bg-amber-500 text-stone-950' : 'text-stone-200 hover:bg-white/10'"
            >
              {{ opt.label }}
            </button>
          }
        </div>
      }
      </div>
    </div>
  `,
})
export class ProgressStoryPreviewComponent {
  records = input<ProgressMetricRecord[]>([]);
  includePhotos = input<boolean>(true);
  collageLayout = input<'cards' | 'fullbleed'>('fullbleed');
  photoView = input<ProgressPhotoView>('all');
  aspectRatio = input<ProgressAspectRatio>('9:16');
  overlayStyle = input<ProgressOverlayStyle>('glass');
  generatedImageUrl = input<string | null>(null);
  isBusy = input<boolean>(false);
  userName = input<string>('atleta');
  userImageUrl = input<string | null>(null);
  kinLogoUrl = input<string | null>(null);
  kinName = input<string | null>(null);
  metrics = input<ProgressPreviewMetricsData>({ title: 'MIS MEDIDAS', cells: [] });

  layoutChange = output<'cards' | 'fullbleed'>();
  photoViewChange = output<ProgressPhotoView>();
  aspectRatioChange = output<ProgressAspectRatio>();
  overlayStyleChange = output<ProgressOverlayStyle>();
  transformsChange = output<Record<string, ProgressCellTransform>>();
  backdropPosChange = output<{ xRatio: number; yRatio: number }>();

  public isAngleMenuOpen = signal<boolean>(false);
  public isAspectMenuOpen = signal<boolean>(false);
  public isOverlayMenuOpen = signal<boolean>(false);
  public selectedCellKey = signal<string | null>(null);
  public cellTransforms = signal<Record<string, ProgressCellTransform>>({});
  public cellNaturalRatios = signal<Record<string, number>>({});
  public backdropPos = signal<{ xRatio: number; yRatio: number }>({ xRatio: 0.5, yRatio: 0.81 });
  public isDraggingBackdrop = signal<boolean>(false);

  public readonly angleOptions: Array<{ key: ProgressPhotoView; label: string }> = [
    { key: 'all', label: 'Todas' },
    { key: 'frontal', label: 'Frontal' },
    { key: 'lateral', label: 'Lateral' },
    { key: 'espalda', label: 'Trasera' },
  ];

  public readonly aspectOptions: Array<{ key: ProgressAspectRatio; hint: string }> = [
    { key: '9:16', hint: 'Historia' },
    { key: '3:4', hint: 'Retrato' },
    { key: '4:5', hint: 'Feed IG' },
    { key: '1:1', hint: 'Cuadro' },
  ];

  public readonly overlayOptions: Array<{ key: ProgressOverlayStyle; label: string; hint: string }> = [
    { key: 'glass', label: 'Glass', hint: 'Tarjeta' },
    { key: 'minimal', label: 'Minimal', hint: 'Limpio' },
    { key: 'pills', label: 'Cápsulas', hint: 'Pills' },
    { key: 'editorial', label: 'Editorial', hint: 'Pro' },
    { key: 'none', label: 'Omitir', hint: 'Sin datos' },
  ];

  public frameAspectClass = computed(() => {
    switch (this.aspectRatio()) {
      case '1:1':
        return 'aspect-square max-w-[320px]';
      case '4:5':
        return 'aspect-[4/5] max-w-[310px]';
      case '3:4':
        return 'aspect-[3/4] max-w-[305px]';
      case '9:16':
      default:
        return 'aspect-[9/16] max-w-[295px]';
    }
  });

  private frameRatioNumber = computed(() => {
    switch (this.aspectRatio()) {
      case '1:1':
        return 1;
      case '4:5':
        return 4 / 5;
      case '3:4':
        return 3 / 4;
      case '9:16':
      default:
        return 9 / 16;
    }
  });

  private activePointers = new Map<number, { x: number; y: number }>();
  private gestureStart = {
    cellKey: '',
    offsetX: 0,
    offsetY: 0,
    scale: 1,
    centerX: 0,
    centerY: 0,
    pinchDist: 0,
  };
  private backdropDragStart = {
    pointerX: 0,
    pointerY: 0,
    startXRatio: 0.5,
    startYRatio: 0.81,
    containerW: 320,
    containerH: 568,
  };

  public isInteractiveFullBleed = computed(
    () => this.includePhotos() && this.collageLayout() === 'fullbleed'
  );

  public sortedRecords = computed(() =>
    [...(this.records() || [])].sort(
      (a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime()
    )
  );

  public gridDims = computed(() => {
    const count = Math.max(1, this.sortedRecords().length);
    if (this.photoView() === 'all') {
      return { cols: 3, rows: count };
    }
    const cols = count === 1 ? 1 : count === 2 ? 2 : count === 3 ? 3 : 2;
    const rows = count <= 3 ? 1 : 2;
    return { cols, rows };
  });

  public interactiveCells = computed<InteractiveCellItem[]>(() => {
    const recs = this.sortedRecords();
    const view = this.photoView();
    const count = recs.length;

    if (view === 'all') {
      const out: InteractiveCellItem[] = [];
      recs.forEach((rec, rIdx) => {
        const angles: Array<{ k: string; label: string; url: string | null | undefined }> = [
          { k: 'frontal', label: 'FRONTAL', url: rec.foto_frontal_url },
          { k: 'lateral', label: 'LATERAL', url: rec.foto_lateral_url },
          { k: 'espalda', label: 'ESPALDA', url: rec.foto_espalda_url },
        ];
        angles.forEach((a, cIdx) => {
          out.push({
            key: `${rec.id}_${a.k}`,
            url: a.url || null,
            label: a.label,
            datePill: null,
            isLatest: rIdx === count - 1,
            col: cIdx,
            row: rIdx,
          });
        });
      });
      return out;
    }

    const rows = count <= 3 ? 1 : 2;
    return recs.map((rec, i) => {
      const url =
        view === 'frontal'
          ? rec.foto_frontal_url
          : view === 'lateral'
            ? rec.foto_lateral_url
            : rec.foto_espalda_url;
      const label = view === 'frontal' ? 'FRONTAL' : view === 'lateral' ? 'LATERAL' : 'TRASERA';
      return {
        key: `${rec.id}_${view}`,
        url: url || null,
        label,
        datePill: this.formatRowDateLabel(rec.timestamp, i, count),
        isLatest: i === count - 1,
        col: rows === 1 ? i : i % 2,
        row: rows === 1 ? 0 : Math.floor(i / 2),
      };
    });
  });

  public selectedCellTransform = computed<ProgressCellTransform>(() => {
    const key = this.selectedCellKey() || this.interactiveCells()[0]?.key;
    return key ? this.getCellTransform(key) : DEFAULT_TRANSFORM;
  });

  constructor() {
    effect(() => {
      const cells = this.interactiveCells();
      const curr = this.selectedCellKey();
      if (cells.length > 0 && (!curr || !cells.some((c) => c.key === curr))) {
        this.selectedCellKey.set(cells[0].key);
      }
    });
  }

  public isImageWiderThanCell(key: string): boolean {
    const dims = this.gridDims();
    const cellRatio = this.frameRatioNumber() * (dims.rows / dims.cols);
    const natRatio = this.cellNaturalRatios()[key];
    if (natRatio) return natRatio > cellRatio;
    return dims.cols > dims.rows;
  }

  public onCellImageLoad(event: Event, key: string, _cellEl: HTMLElement): void {
    const img = event.target as HTMLImageElement | null;
    if (!img || !img.naturalWidth || !img.naturalHeight) return;
    const natRatio = img.naturalWidth / img.naturalHeight;
    this.cellNaturalRatios.update((curr) => ({ ...curr, [key]: natRatio }));
  }

  public getCellTransform(key: string): ProgressCellTransform {
    return this.cellTransforms()[key] || DEFAULT_TRANSFORM;
  }

  public buildCssTransform(t: ProgressCellTransform): string {
    const sx = t.scale * (t.flipX ? -1 : 1);
    const sy = t.scale * (t.flipY ? -1 : 1);
    return `translate(calc(-50% + ${(t.offsetX * 100).toFixed(2)}%), calc(-50% + ${(t.offsetY * 100).toFixed(2)}%)) scale(${sx.toFixed(3)}, ${sy.toFixed(3)})`;
  }

  public formatRowDateLabel(timestamp: string, _idx: number, _total: number): string {
    let dateText = timestamp;
    try {
      const d = new Date(timestamp);
      dateText = d
        .toLocaleDateString('es-ES', { day: 'numeric', month: 'short', year: 'numeric' })
        .toUpperCase();
    } catch { }
    return dateText;
  }

  private updateCellTransform(key: string, patch: Partial<ProgressCellTransform>): void {
    const prev = this.getCellTransform(key);
    const next: ProgressCellTransform = {
      offsetX: Math.max(-1.2, Math.min(1.2, patch.offsetX ?? prev.offsetX)),
      offsetY: Math.max(-1.2, Math.min(1.2, patch.offsetY ?? prev.offsetY)),
      scale: Math.max(0.45, Math.min(3.5, Math.round((patch.scale ?? prev.scale) * 100) / 100)),
      flipX: patch.flipX ?? prev.flipX,
      flipY: patch.flipY ?? prev.flipY,
    };
    const updated = { ...this.cellTransforms(), [key]: next };
    this.cellTransforms.set(updated);
    this.transformsChange.emit(updated);
  }

  // --- Gestos por celda (Mouse drag, 1-finger pan, 2-finger pinch zoom, wheel zoom) ---
  public onCellPointerDown(event: PointerEvent, cellKey: string, el: HTMLElement): void {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    event.preventDefault();
    this.isAngleMenuOpen.set(false);
    this.isAspectMenuOpen.set(false);
    this.isOverlayMenuOpen.set(false);
    this.selectedCellKey.set(cellKey);
    if (event.pointerType === 'mouse') {
      this.activePointers.clear();
    }
    try {
      el.setPointerCapture(event.pointerId);
    } catch { }
    this.activePointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    this.captureGestureBaseline(cellKey);
  }

  public onCellPointerMove(event: PointerEvent, cellKey: string, el: HTMLElement): void {
    if (event.pointerType === 'mouse' && event.buttons === 0) {
      this.activePointers.clear();
      return;
    }
    if (!this.activePointers.has(event.pointerId) || this.gestureStart.cellKey !== cellKey) return;
    event.preventDefault();
    this.activePointers.set(event.pointerId, { x: event.clientX, y: event.clientY });

    const rect = el.getBoundingClientRect();
    const w = rect.width || 120;
    const h = rect.height || 300;
    const pts = Array.from(this.activePointers.values());

    if (pts.length >= 2 && this.gestureStart.pinchDist > 10) {
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      const midX = (pts[0].x + pts[1].x) / 2;
      const midY = (pts[0].y + pts[1].y) / 2;
      const nextScale = this.gestureStart.scale * (dist / this.gestureStart.pinchDist);
      this.updateCellTransform(cellKey, {
        scale: nextScale,
        offsetX: this.gestureStart.offsetX + (midX - this.gestureStart.centerX) / w,
        offsetY: this.gestureStart.offsetY + (midY - this.gestureStart.centerY) / h,
      });
    } else if (pts.length === 1) {
      this.updateCellTransform(cellKey, {
        offsetX: this.gestureStart.offsetX + (pts[0].x - this.gestureStart.centerX) / w,
        offsetY: this.gestureStart.offsetY + (pts[0].y - this.gestureStart.centerY) / h,
      });
    }
  }

  public onCellPointerUp(event: PointerEvent, cellKey: string, el: HTMLElement): void {
    try {
      if (el.hasPointerCapture(event.pointerId)) {
        el.releasePointerCapture(event.pointerId);
      }
    } catch { }
    this.activePointers.delete(event.pointerId);
    if (this.activePointers.size > 0) {
      this.captureGestureBaseline(cellKey);
    }
  }

  public onCellLostPointerCapture(event: PointerEvent, cellKey: string): void {
    this.activePointers.delete(event.pointerId);
    if (this.activePointers.size > 0) {
      this.captureGestureBaseline(cellKey);
    }
  }

  public onCellWheel(event: WheelEvent, cellKey: string): void {
    event.preventDefault();
    this.selectedCellKey.set(cellKey);
    const curr = this.getCellTransform(cellKey);
    const delta = event.deltaY < 0 ? 0.1 : -0.1;
    this.updateCellTransform(cellKey, { scale: curr.scale + delta });
  }

  private captureGestureBaseline(cellKey: string): void {
    const t = this.getCellTransform(cellKey);
    const pts = Array.from(this.activePointers.values());
    if (pts.length >= 2) {
      this.gestureStart = {
        cellKey,
        offsetX: t.offsetX,
        offsetY: t.offsetY,
        scale: t.scale,
        centerX: (pts[0].x + pts[1].x) / 2,
        centerY: (pts[0].y + pts[1].y) / 2,
        pinchDist: Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y),
      };
    } else if (pts.length === 1) {
      this.gestureStart = {
        cellKey,
        offsetX: t.offsetX,
        offsetY: t.offsetY,
        scale: t.scale,
        centerX: pts[0].x,
        centerY: pts[0].y,
        pinchDist: 0,
      };
    }
  }

  // --- Acciones del Toolbox ---
  public toggleAspectMenu(): void {
    this.isAngleMenuOpen.set(false);
    this.isOverlayMenuOpen.set(false);
    this.isAspectMenuOpen.update((v) => !v);
  }

  public toggleAngleMenu(): void {
    this.isAspectMenuOpen.set(false);
    this.isOverlayMenuOpen.set(false);
    this.isAngleMenuOpen.update((v) => !v);
  }

  public toggleOverlayMenu(): void {
    this.isAspectMenuOpen.set(false);
    this.isAngleMenuOpen.set(false);
    this.isOverlayMenuOpen.update((v) => !v);
  }

  public selectAspectRatio(ratio: ProgressAspectRatio): void {
    this.isAspectMenuOpen.set(false);
    this.aspectRatioChange.emit(ratio);
  }

  public selectOverlayStyle(style: ProgressOverlayStyle): void {
    this.isOverlayMenuOpen.set(false);
    this.overlayStyleChange.emit(style);
  }

  public toggleLayout(): void {
    this.isAngleMenuOpen.set(false);
    this.isAspectMenuOpen.set(false);
    this.isOverlayMenuOpen.set(false);
    this.layoutChange.emit(this.collageLayout() === 'fullbleed' ? 'cards' : 'fullbleed');
  }

  public selectAngle(view: ProgressPhotoView): void {
    this.isAngleMenuOpen.set(false);
    this.photoViewChange.emit(view);
  }

  public adjustSelectedZoom(delta: number): void {
    const key = this.selectedCellKey() || this.interactiveCells()[0]?.key;
    if (!key) return;
    const curr = this.getCellTransform(key);
    this.updateCellTransform(key, { scale: curr.scale + delta });
  }

  public flipSelected(axis: 'x' | 'y'): void {
    const key = this.selectedCellKey() || this.interactiveCells()[0]?.key;
    if (!key) return;
    const curr = this.getCellTransform(key);
    if (axis === 'x') this.updateCellTransform(key, { flipX: !curr.flipX });
    else this.updateCellTransform(key, { flipY: !curr.flipY });
  }

  public resetSelectedAndBackdrop(): void {
    const key = this.selectedCellKey();
    if (key) {
      const updated = { ...this.cellTransforms() };
      delete updated[key];
      this.cellTransforms.set(updated);
      this.transformsChange.emit(updated);
    }
    const centered = { xRatio: 0.5, yRatio: 0.81 };
    this.backdropPos.set(centered);
    this.backdropPosChange.emit(centered);
  }

  // --- Arrastre del Backdrop de Métricas ---
  public onBackdropPointerDown(event: PointerEvent, containerEl: HTMLElement): void {
    event.preventDefault();
    event.stopPropagation();
    try {
      (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    } catch { }
    const rect = containerEl.getBoundingClientRect();
    const pos = this.backdropPos();
    this.isDraggingBackdrop.set(true);
    this.backdropDragStart = {
      pointerX: event.clientX,
      pointerY: event.clientY,
      startXRatio: pos.xRatio,
      startYRatio: pos.yRatio,
      containerW: rect.width || 320,
      containerH: rect.height || 568,
    };
  }

  public onBackdropPointerMove(event: PointerEvent): void {
    if (!this.isDraggingBackdrop()) return;
    event.preventDefault();
    event.stopPropagation();
    const dx = event.clientX - this.backdropDragStart.pointerX;
    const dy = event.clientY - this.backdropDragStart.pointerY;
    const clampedX = Math.max(0.42, Math.min(0.58, this.backdropDragStart.startXRatio + dx / this.backdropDragStart.containerW));
    const clampedY = Math.max(0.08, Math.min(0.81, this.backdropDragStart.startYRatio + dy / this.backdropDragStart.containerH));
    const next = { xRatio: clampedX, yRatio: clampedY };
    this.backdropPos.set(next);
    this.backdropPosChange.emit(next);
  }

  public onBackdropPointerUp(event: PointerEvent): void {
    if (!this.isDraggingBackdrop()) return;
    event.stopPropagation();
    const target = event.currentTarget as HTMLElement;
    if (target.hasPointerCapture(event.pointerId)) target.releasePointerCapture(event.pointerId);
    this.isDraggingBackdrop.set(false);
  }
}
