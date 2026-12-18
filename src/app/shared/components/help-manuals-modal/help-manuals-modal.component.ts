import { CommonModule } from '@angular/common';
import {
  Component,
  ElementRef,
  EventEmitter,
  HostListener,
  Input,
  OnChanges,
  Output,
  SimpleChanges,
  ViewChild,
  computed,
  inject,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { DomSanitizer, SafeResourceUrl } from '@angular/platform-browser';
import { supabaseClient } from '../../../core/services/supabase.service';

export interface ClientAppManual {
  id: string;
  code: string;
  target_app: 'client' | 'instructor' | 'both';
  module: string;
  title: string;
  description: string;
  keywords: string[];
  pdf_url: string;
  version: string;
  sort_order: number;
  is_published: boolean;
}

function normalizeManualEmbedUrl(rawUrl: string | null | undefined): string {
  const url = String(rawUrl || '').trim();
  if (!url) return '';
  const driveFileMatch = url.match(/drive\.google\.com\/file\/d\/([^/?#]+)/i);
  if (driveFileMatch?.[1]) {
    return `https://drive.google.com/file/d/${driveFileMatch[1]}/preview`;
  }
  const driveOpenMatch = url.match(/drive\.google\.com\/open\?id=([^&#]+)/i);
  if (driveOpenMatch?.[1]) {
    return `https://drive.google.com/file/d/${driveOpenMatch[1]}/preview`;
  }
  return url;
}

function stripAccents(str: string): string {
  return String(str || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

const MODULE_LABELS: Record<string, string> = {
  inicio: 'Inicio',
  nutricion: 'Nutrición',
  suplementacion: 'Suplementación',
  entrenamiento: 'Entrenamiento',
  comunidad: 'Comunidad',
  perfil: 'Perfil',
  kin: 'Mi Kin',
};

@Component({
  selector: 'app-help-manuals-modal',
  standalone: true,
  imports: [CommonModule, FormsModule],
  template: `
    @if (visible) {
      <div
        class="fixed inset-0 z-[1200] bg-black/70 backdrop-blur-xs flex items-end sm:items-center justify-center sm:p-4"
        (click)="close()"
      >
        <div
          class="bg-white w-full sm:max-w-3xl rounded-t-3xl sm:rounded-3xl overflow-hidden shadow-2xl border border-stone-200 flex flex-col h-[92dvh] sm:h-[86vh]"
          (click)="$event.stopPropagation()"
        >
          <!-- HEADER -->
          <div class="px-5 py-4 border-b border-stone-100 bg-stone-50/80 flex items-center justify-between gap-3 shrink-0">
            <div class="flex items-center gap-2.5 min-w-0">
              @if (selectedManual()) {
                <button
                  type="button"
                  (click)="selectedManual.set(null); resetPdfZoom()"
                  class="w-9 h-9 rounded-xl bg-stone-200/80 hover:bg-stone-300 text-stone-700 flex items-center justify-center cursor-pointer shrink-0"
                  title="Volver al índice"
                >
                  <i class="pi pi-arrow-left text-xs"></i>
                </button>
              } @else {
                <div class="w-9 h-9 rounded-2xl bg-kin-primary/15 border border-kin-primary/25 text-kin-primary flex items-center justify-center shrink-0">
                  <i class="pi pi-book text-sm"></i>
                </div>
              }
              <div class="min-w-0">
                <h2 class="text-sm sm:text-base font-black uppercase tracking-tight text-stone-900 truncate">
                  {{ selectedManual() ? selectedManual()!.title : 'Guías y Manuales' }}
                </h2>
                <p class="text-[11px] text-stone-500 truncate">
                  {{ selectedManual() ? (getModuleLabel(selectedManual()!.module) + ' · ' + selectedManual()!.version) : 'Aprende a sacarle el máximo provecho a AWAKIN' }}
                </p>
              </div>
            </div>

            <div class="flex items-center gap-1.5 shrink-0">
              @if (selectedManual(); as cur) {
                <div class="inline-flex items-center rounded-xl bg-stone-200/80 p-0.5 text-stone-700">
                  <button
                    type="button"
                    (click)="zoomOutPdf()"
                    [disabled]="pdfZoom() <= 100"
                    class="w-7 h-7 rounded-lg hover:bg-white disabled:opacity-40 flex items-center justify-center cursor-pointer"
                    title="Alejar"
                  >
                    <i class="pi pi-minus text-[10px]"></i>
                  </button>
                  <button
                    type="button"
                    (click)="resetPdfZoom()"
                    class="px-1.5 h-7 text-[10px] font-black tabular-nums cursor-pointer"
                    title="Restablecer zoom"
                  >
                    {{ pdfZoom() }}%
                  </button>
                  <button
                    type="button"
                    (click)="zoomInPdf()"
                    [disabled]="pdfZoom() >= 250"
                    class="w-7 h-7 rounded-lg hover:bg-white disabled:opacity-40 flex items-center justify-center cursor-pointer"
                    title="Acercar (Ctrl + Scroll)"
                  >
                    <i class="pi pi-plus text-[10px]"></i>
                  </button>
                  <button
                    type="button"
                    (click)="panMode.set(!panMode())"
                    class="w-7 h-7 rounded-lg flex items-center justify-center cursor-pointer transition-colors"
                    [ngClass]="panMode() ? 'bg-stone-900 text-white' : 'hover:bg-white text-stone-600'"
                    title="Modo mover (arrastrar con clic izquierdo)"
                  >
                    <i class="pi pi-arrows-alt text-[10px]"></i>
                  </button>
                </div>
                <a
                  [href]="cur.pdf_url"
                  target="_blank"
                  rel="noopener noreferrer"
                  class="px-2.5 sm:px-3 py-2 rounded-xl bg-stone-900 hover:bg-stone-800 text-white text-xs font-black flex items-center gap-1.5"
                >
                  <i class="pi pi-external-link text-[10px]"></i>
                  <span class="hidden sm:inline">Abrir PDF</span>
                </a>
              }
              <button
                type="button"
                (click)="close()"
                class="w-8 h-8 rounded-full bg-stone-200/70 hover:bg-stone-300 text-stone-600 flex items-center justify-center cursor-pointer"
              >
                <i class="pi pi-times text-xs"></i>
              </button>
            </div>
          </div>

          <!-- BODY: VISOR PDF O ÍNDICE FAQ -->
          @if (selectedManual(); as cur) {
            <div
              #pdfScrollContainer
              (wheel)="onPdfWheel($event)"
              class="flex-1 bg-stone-900 relative overflow-auto select-none"
              style="-webkit-overflow-scrolling: touch; touch-action: pan-x pan-y pinch-zoom;"
            >
              <iframe
                [src]="getSafeEmbedUrl(cur.pdf_url)"
                [style.width.%]="pdfZoom()"
                [style.height.%]="pdfZoom()"
                [class.pointer-events-none]="isCtrlPressed() || isPanning() || (panMode() && pdfZoom() > 100)"
                class="border-0 block"
                allow="autoplay"
                title="Vista previa del manual"
              ></iframe>
              @if (isCtrlPressed() || (panMode() && pdfZoom() > 100)) {
                <div
                  (mousedown)="startPan($event)"
                  (touchstart)="onOverlayTouchStart($event)"
                  (touchmove)="onOverlayTouchMove($event)"
                  (touchend)="onOverlayTouchEnd()"
                  (touchcancel)="onOverlayTouchEnd()"
                  class="absolute inset-0 z-10"
                  [style.width.%]="pdfZoom()"
                  [style.height.%]="pdfZoom()"
                  [ngClass]="isPanning() ? 'cursor-grabbing' : 'cursor-grab'"
                ></div>
              }
            </div>
          } @else {
            <div class="p-4 border-b border-stone-100 space-y-3 shrink-0 bg-white">
              <div class="relative">
                <i class="pi pi-search text-stone-400 text-xs absolute left-3.5 top-1/2 -translate-y-1/2"></i>
                <input
                  type="text"
                  [ngModel]="searchQuery()"
                  (ngModelChange)="searchQuery.set($event)"
                  placeholder="Buscar guía (ej: instalar, comidas, suplementos, rutina)..."
                  class="w-full h-10 pl-9 pr-9 rounded-2xl border border-stone-200 bg-stone-50 focus:bg-white focus:border-kin-primary text-xs font-semibold text-stone-800 outline-hidden"
                />
                @if (searchQuery()) {
                  <button
                    type="button"
                    (click)="searchQuery.set('')"
                    class="absolute right-3 top-1/2 -translate-y-1/2 text-stone-400 hover:text-stone-700 cursor-pointer"
                  >
                    <i class="pi pi-times text-xs"></i>
                  </button>
                }
              </div>

              <div class="flex items-center gap-1.5 overflow-x-auto pb-0.5">
                <button
                  type="button"
                  (click)="selectedModule.set('ALL')"
                  class="px-3 py-1.5 rounded-xl text-[11px] font-black uppercase tracking-wider border shrink-0 cursor-pointer transition-all"
                  [ngClass]="selectedModule() === 'ALL'
                    ? 'bg-kin-primary text-white border-kin-primary shadow-xs'
                    : 'bg-white text-stone-600 border-stone-200 hover:bg-stone-50'"
                >
                  Todos ({{ manuals().length }})
                </button>
                @for (mod of availableModules(); track mod) {
                  <button
                    type="button"
                    (click)="selectedModule.set(mod)"
                    class="px-3 py-1.5 rounded-xl text-[11px] font-black uppercase tracking-wider border shrink-0 cursor-pointer transition-all"
                    [ngClass]="selectedModule() === mod
                      ? 'bg-kin-primary text-white border-kin-primary shadow-xs'
                      : 'bg-white text-stone-600 border-stone-200 hover:bg-stone-50'"
                  >
                    {{ getModuleLabel(mod) }}
                  </button>
                }
              </div>
            </div>

            <div class="flex-1 overflow-y-auto p-4 space-y-2.5 bg-stone-50/50">
              @if (loading()) {
                <div class="py-16 text-center text-stone-400 text-xs font-bold space-y-2">
                  <i class="pi pi-spin pi-spinner text-xl text-kin-primary"></i>
                  <p>Cargando guías y manuales...</p>
                </div>
              } @else if (filteredManuals().length === 0) {
                <div class="py-16 text-center space-y-2">
                  <i class="pi pi-book text-3xl text-stone-300"></i>
                  <p class="text-sm font-black text-stone-700">No encontramos guías con ese filtro</p>
                  <p class="text-xs text-stone-500">Prueba otra búsqueda o toca "Todos".</p>
                </div>
              } @else {
                <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  @for (m of filteredManuals(); track m.id) {
                    <button
                      type="button"
                      (click)="openManual(m)"
                      class="text-left p-4 rounded-2xl bg-white border border-stone-200/90 hover:border-kin-primary/50 hover:shadow-md transition-all cursor-pointer group flex flex-col justify-between gap-2.5"
                    >
                      <div class="space-y-1.5">
                        <div class="flex items-center justify-between gap-2">
                          <div class="flex items-center gap-1.5">
                            @if (m.code) {
                              <span class="px-2 py-0.5 rounded-lg bg-stone-900 text-amber-400 text-[10px] font-black uppercase">
                                {{ m.code }}
                              </span>
                            }
                            <span class="px-2 py-0.5 rounded-lg bg-kin-primary/10 text-kin-primary text-[10px] font-black uppercase">
                              {{ getModuleLabel(m.module) }}
                            </span>
                          </div>
                          <span class="text-[10px] font-bold text-stone-400">{{ m.version }}</span>
                        </div>
                        <h3 class="text-sm font-black text-stone-900 group-hover:text-kin-primary transition-colors leading-snug">
                          {{ m.title }}
                        </h3>
                        @if (m.description) {
                          <p class="text-xs text-stone-500 line-clamp-2 leading-relaxed">{{ m.description }}</p>
                        }
                      </div>

                      <div class="flex items-center justify-between pt-2 border-t border-stone-100 text-[11px] font-black text-kin-primary">
                        <span class="flex items-center gap-1.5">
                          <i class="pi pi-file-pdf text-xs"></i>
                          <span>Ver guía PDF</span>
                        </span>
                        <i class="pi pi-chevron-right text-[10px] group-hover:translate-x-0.5 transition-transform"></i>
                      </div>
                    </button>
                  }
                </div>
              }
            </div>
          }
        </div>
      </div>
    }
  `,
})
export class HelpManualsModalComponent implements OnChanges {
  private readonly sanitizer = inject(DomSanitizer);
  private readonly urlCache = new Map<string, SafeResourceUrl>();

  @Input() visible = false;
  @Output() visibleChange = new EventEmitter<boolean>();

  loading = signal(false);
  manuals = signal<ClientAppManual[]>([]);
  searchQuery = signal('');
  selectedModule = signal<string>('ALL');
  @ViewChild('pdfScrollContainer') pdfScrollContainerRef?: ElementRef<HTMLDivElement>;
  selectedManual = signal<ClientAppManual | null>(null);
  pdfZoom = signal<number>(100);
  panMode = signal<boolean>(true);
  isCtrlPressed = signal<boolean>(false);
  isPanning = signal<boolean>(false);
  private panStartX = 0;
  private panStartY = 0;
  private panScrollLeft = 0;
  private panScrollTop = 0;
  private pinchStartDist = 0;
  private pinchStartZoom = 100;

  @HostListener('window:keydown', ['$event'])
  onWindowKeyDown(e: KeyboardEvent): void {
    if (e.ctrlKey || e.metaKey) this.isCtrlPressed.set(true);
  }

  @HostListener('window:keyup', ['$event'])
  onWindowKeyUp(e: KeyboardEvent): void {
    if (!e.ctrlKey && !e.metaKey) this.isCtrlPressed.set(false);
  }

  @HostListener('window:blur')
  onWindowBlur(): void {
    this.isCtrlPressed.set(false);
    this.isPanning.set(false);
  }

  @HostListener('window:mousemove', ['$event'])
  onWindowMouseMove(e: MouseEvent): void {
    if (!this.isPanning()) return;
    const el = this.pdfScrollContainerRef?.nativeElement;
    if (!el) return;
    el.scrollLeft = this.panScrollLeft - (e.clientX - this.panStartX);
    el.scrollTop = this.panScrollTop - (e.clientY - this.panStartY);
  }

  @HostListener('window:mouseup')
  onWindowMouseUp(): void {
    if (this.isPanning()) this.isPanning.set(false);
  }

  startPan(e: MouseEvent): void {
    if (e.button !== 0 || !this.panMode() || this.pdfZoom() <= 100) return;
    const el = this.pdfScrollContainerRef?.nativeElement;
    if (!el) return;
    e.preventDefault();
    this.isPanning.set(true);
    this.panStartX = e.clientX;
    this.panStartY = e.clientY;
    this.panScrollLeft = el.scrollLeft;
    this.panScrollTop = el.scrollTop;
  }

  onPdfWheel(e: WheelEvent): void {
    if (!e.ctrlKey && !e.metaKey) return;
    e.preventDefault();
    e.stopPropagation();
    if (e.deltaY < 0) {
      this.zoomInPdf();
    } else if (e.deltaY > 0) {
      this.zoomOutPdf();
    }
  }

  private getTouchDistance(touches: TouchList): number {
    const dx = touches[0].clientX - touches[1].clientX;
    const dy = touches[0].clientY - touches[1].clientY;
    return Math.hypot(dx, dy);
  }

  onOverlayTouchStart(e: TouchEvent): void {
    if (e.touches.length === 2) {
      e.preventDefault();
      this.pinchStartDist = this.getTouchDistance(e.touches);
      this.pinchStartZoom = this.pdfZoom();
    }
  }

  onOverlayTouchMove(e: TouchEvent): void {
    if (e.touches.length === 2 && this.pinchStartDist > 0) {
      e.preventDefault();
      const dist = this.getTouchDistance(e.touches);
      const scale = dist / this.pinchStartDist;
      const nextZoom = Math.round((this.pinchStartZoom * scale) / 5) * 5;
      this.pdfZoom.set(Math.max(100, Math.min(250, nextZoom)));
    }
  }

  onOverlayTouchEnd(): void {
    this.pinchStartDist = 0;
  }

  zoomInPdf(): void {
    this.pdfZoom.update((z) => Math.min(250, z + 25));
  }

  zoomOutPdf(): void {
    this.pdfZoom.update((z) => Math.max(100, z - 25));
  }

  resetPdfZoom(): void {
    this.pdfZoom.set(100);
    this.isPanning.set(false);
  }

  availableModules = computed(() => {
    const mods = new Set<string>();
    for (const m of this.manuals()) {
      if (m.module) mods.add(m.module);
    }
    return Array.from(mods);
  });

  filteredManuals = computed(() => {
    const q = stripAccents(this.searchQuery());
    const mod = this.selectedModule();
    return this.manuals().filter((m) => {
      if (mod !== 'ALL' && m.module !== mod) return false;
      if (!q) return true;
      const tokens = q.split(/\s+/).filter(Boolean);
      const haystack = stripAccents(
        [m.code, m.title, m.description, m.module, this.getModuleLabel(m.module), ...(m.keywords || [])].join(' ')
      );
      return tokens.every((t) => haystack.includes(t));
    });
  });

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['visible'] && this.visible) {
      this.selectedManual.set(null);
      void this.loadManuals();
    }
  }

  close(): void {
    this.visible = false;
    this.visibleChange.emit(false);
  }

  openManual(m: ClientAppManual): void {
    this.selectedManual.set(m);
  }

  getModuleLabel(mod: string): string {
    return MODULE_LABELS[String(mod || '').toLowerCase()] || mod || 'General';
  }

  getSafeEmbedUrl(rawUrl: string): SafeResourceUrl {
    const embed = normalizeManualEmbedUrl(rawUrl);
    const cached = this.urlCache.get(embed);
    if (cached) return cached;
    const safe = this.sanitizer.bypassSecurityTrustResourceUrl(embed);
    this.urlCache.set(embed, safe);
    return safe;
  }

  private async loadManuals(): Promise<void> {
    this.loading.set(true);
    try {
      const { data, error } = await supabaseClient
        .from('app_manuals')
        .select('*')
        .in('target_app', ['client', 'both'])
        .eq('is_published', true)
        .order('sort_order', { ascending: true })
        .order('created_at', { ascending: true });
      if (!error && Array.isArray(data)) {
        this.manuals.set(data as ClientAppManual[]);
      }
    } catch (err) {
      console.warn('Error cargando guías y manuales:', err);
    } finally {
      this.loading.set(false);
    }
  }
}
