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

function isGoogleDrivePreviewUrl(rawUrl: string | null | undefined): boolean {
  return /drive\.google\.com\/(file\/d\/|open\?id=)/i.test(String(rawUrl || ''));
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
                  (click)="backToIndex()"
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
                  @if (selectedManual(); as cur) {
                    {{ getModuleLabel(cur.module) }} · {{ cur.version }}
                    @if (pdfPageCount() > 0) {
                      <span> · {{ pdfPageCount() }} {{ pdfPageCount() === 1 ? 'página' : 'páginas' }}</span>
                    }
                  } @else {
                    Aprende a sacarle el máximo provecho a AWAKIN
                  }
                </p>
              </div>
            </div>

            <div class="flex items-center gap-1.5 shrink-0">
              @if (selectedManual(); as cur) {
                <div class="hidden sm:inline-flex items-center rounded-xl bg-stone-200/80 p-0.5 text-stone-700">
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
              (mousedown)="startPan($event)"
              class="flex-1 bg-stone-900 relative overflow-auto select-none"
              [ngClass]="panMode() && pdfZoom() > 100 ? (isPanning() ? 'sm:cursor-grabbing' : 'sm:cursor-grab') : ''"
              style="-webkit-overflow-scrolling: touch; touch-action: pan-x pan-y;"
            >
              @if (useIframeFallback()) {
                <iframe
                  [src]="getSafeEmbedUrl(cur.pdf_url)"
                  [style.width.%]="pdfZoom()"
                  [style.height.%]="pdfZoom()"
                  [class.pointer-events-none]="isCtrlPressed() || isPanning() || (panMode() && pdfZoom() > 100)"
                  class="border-0 block"
                  allow="autoplay"
                  title="Vista previa del manual"
                ></iframe>
              } @else {
                @if (pdfLoading()) {
                  <div class="absolute inset-0 z-20 flex flex-col items-center justify-center gap-2.5 text-stone-300 bg-stone-900/90">
                    <i class="pi pi-spin pi-spinner text-2xl text-kin-primary"></i>
                    <span class="text-xs font-bold tracking-wide">Cargando manual PDF...</span>
                  </div>
                }
                <div
                  class="min-h-full mx-auto transition-[width] duration-150"
                  [style.width.%]="pdfZoom()"
                >
                  <div
                    #pdfCanvasHost
                    class="flex flex-col items-center gap-3 p-3 sm:p-5 w-full"
                  ></div>
                </div>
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
  @ViewChild('pdfCanvasHost') pdfCanvasHostRef?: ElementRef<HTMLDivElement>;
  selectedManual = signal<ClientAppManual | null>(null);
  pdfZoom = signal<number>(100);
  pdfLoading = signal<boolean>(false);
  pdfPageCount = signal<number>(0);
  useIframeFallback = signal<boolean>(false);
  private pdfRenderSeq = 0;
  panMode = signal<boolean>(true);
  isCtrlPressed = signal<boolean>(false);
  isPanning = signal<boolean>(false);
  private panStartX = 0;
  private panStartY = 0;
  private panScrollLeft = 0;
  private panScrollTop = 0;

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
      this.pdfRenderSeq++;
      this.selectedManual.set(null);
      this.pdfPageCount.set(0);
      this.pdfLoading.set(false);
      this.useIframeFallback.set(false);
      void this.loadManuals();
    } else if (changes['visible'] && !this.visible) {
      this.pdfRenderSeq++;
    }
  }

  close(): void {
    this.pdfRenderSeq++;
    this.visible = false;
    this.visibleChange.emit(false);
  }

  backToIndex(): void {
    this.pdfRenderSeq++;
    this.selectedManual.set(null);
    this.pdfPageCount.set(0);
    this.pdfLoading.set(false);
    this.useIframeFallback.set(false);
    this.resetPdfZoom();
  }

  openManual(m: ClientAppManual): void {
    this.resetPdfZoom();
    this.pdfPageCount.set(0);
    this.selectedManual.set(m);

    if (isGoogleDrivePreviewUrl(m.pdf_url)) {
      this.useIframeFallback.set(true);
      this.pdfLoading.set(false);
      return;
    }

    this.useIframeFallback.set(false);
    const seq = ++this.pdfRenderSeq;
    setTimeout(() => {
      void this.renderPdfWithPdfJs(m.pdf_url, seq);
    }, 0);
  }

  private async renderPdfWithPdfJs(pdfUrl: string, seq: number): Promise<void> {
    const host = this.pdfCanvasHostRef?.nativeElement;
    if (!host || seq !== this.pdfRenderSeq) return;

    host.innerHTML = '';
    this.pdfLoading.set(true);

    try {
      const pdfjsLib = await import('pdfjs-dist');
      if (seq !== this.pdfRenderSeq) return;

      pdfjsLib.GlobalWorkerOptions.workerSrc = '/pdf.worker.min.mjs';

      const loadingTask = pdfjsLib.getDocument({
        url: pdfUrl,
        withCredentials: false,
      });
      const pdfDoc = await loadingTask.promise;
      if (seq !== this.pdfRenderSeq) {
        void loadingTask.destroy();
        return;
      }

      this.pdfPageCount.set(pdfDoc.numPages);
      const containerW = Math.max(280, Math.min(780, (this.pdfScrollContainerRef?.nativeElement?.clientWidth || 380) - 24));
      const dpr = Math.min(typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1, 2.5);

      for (let pageNum = 1; pageNum <= pdfDoc.numPages; pageNum++) {
        if (seq !== this.pdfRenderSeq) {
          void loadingTask.destroy();
          return;
        }
        const page = await pdfDoc.getPage(pageNum);
        const baseViewport = page.getViewport({ scale: 1 });
        const fitScale = containerW / baseViewport.width;
        const renderViewport = page.getViewport({ scale: fitScale * dpr });

        const canvas = document.createElement('canvas');
        canvas.width = Math.floor(renderViewport.width);
        canvas.height = Math.floor(renderViewport.height);
        canvas.style.width = '100%';
        canvas.style.maxWidth = '780px';
        canvas.style.height = 'auto';
        canvas.className = 'block rounded-xl shadow-lg bg-white';

        const ctx = canvas.getContext('2d');
        if (ctx) {
          await page.render({ canvasContext: ctx, viewport: renderViewport, canvas }).promise;
        }

        if (seq !== this.pdfRenderSeq) {
          void loadingTask.destroy();
          return;
        }
        host.appendChild(canvas);
      }
    } catch (err) {
      if (seq !== this.pdfRenderSeq) return;
      console.warn('Error renderizando PDF con pdfjs-dist, usando fallback iframe:', err);
      this.useIframeFallback.set(true);
    } finally {
      if (seq === this.pdfRenderSeq) {
        this.pdfLoading.set(false);
      }
    }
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
