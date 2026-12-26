import { Component, input, model, signal, effect, computed, untracked, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { PrimeNGModule } from '../../../../shared/prime-ng.module';
import { AthleteService } from '../../../../core/services/athlete.service';
import { ThemeService } from '../../../../core/services/theme.service';
import {
  MenuPlan,
  WeeklyTemplate,
  DishItem,
} from '../../models/intake.models';
import {
  AggregatedShoppingItem,
  ShoppingListPdfBranding,
  ShoppingListResult,
  WeeklyPlanSelectionInput,
  generateShoppingListFromWeeklyPlans,
  generateShoppingListFromDish,
  formatShoppingListAsText,
  generateShoppingListPdf,
} from '../../../../core/helpers/shopping-list.helper';
import { matchesNormalizedSearch } from '../../../../core/helpers/search-normalize.helper';

export interface WeeklyPlanSelection {
  rowId: string;
  templateId: string | null;
  quantity: number;
}

@Component({
  selector: 'app-shopping-list-drawer',
  standalone: true,
  imports: [CommonModule, PrimeNGModule, FormsModule],
  templateUrl: './shopping-list-drawer.html',
  styleUrl: './shopping-list-drawer.css',
})
export class ShoppingListDrawer {
  private readonly athleteService = inject(AthleteService);
  private readonly themeService = inject(ThemeService);

  readonly Math = Math;
  isOpen = model<boolean>(false);
  athleteId = input<string | null>(null);
  availableMenus = input<MenuPlan[]>([]);
  weekAssignments = input<WeeklyTemplate[]>([]);
  initialDish = input<DishItem | null>(null);
  initialWeeklyPlanId = input<string | null>(null);

  // Estados de Vista
  currentStep = signal<'configure' | 'result'>('configure');
  selectedMode = signal<'semanal' | 'receta'>('semanal');

  // Estado para Selección Semanal
  weeklyPlanSelections = signal<WeeklyPlanSelection[]>([
    { rowId: 'row-init', templateId: null, quantity: 1 },
  ]);
  readonly dayChips = [
    { idx: 0, label: 'Lun' },
    { idx: 1, label: 'Mar' },
    { idx: 2, label: 'Mié' },
    { idx: 3, label: 'Jue' },
    { idx: 4, label: 'Vie' },
    { idx: 5, label: 'Sáb' },
    { idx: 6, label: 'Dom' },
  ];
  selectedDays = signal<number[]>([0, 1, 2, 3, 4, 5, 6]);

  // Estado para Selección por Receta
  selectedDish = signal<DishItem | null>(null);
  dishPortions = signal<number>(1);

  // Resultado de la Lista Generada
  activeResult = signal<ShoppingListResult | null>(null);
  selectedCategoryFilter = signal<string>('TODOS');
  searchQuery = signal<string>('');
  copyFeedback = signal<string | null>(null);
  isGeneratingPdf = signal<boolean>(false);

  canShare = computed(() => {
    if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
    const ua = navigator.userAgent || '';
    const isMobile = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(ua);
    const hasTouch = 'ontouchstart' in window || navigator.maxTouchPoints > 0;
    return isMobile && hasTouch && typeof navigator.share === 'function';
  });

  hasValidSelection = computed(() => {
    if (this.selectedMode() === 'semanal') {
      return (
        this.selectedDays().length > 0 &&
        this.weeklyPlanSelections().some((s) => s.templateId !== null && s.quantity > 0)
      );
    }
    if (this.selectedMode() === 'receta') {
      return !!this.selectedDish() && this.dishPortions() > 0;
    }
    return false;
  });

  constructor() {
    // Preseleccionar el plan semanal activo o primero si existe
    effect(() => {
      const plans = this.weekAssignments();
      const currentSelections = untracked(() => this.weeklyPlanSelections());
      if (plans.length > 0 && currentSelections.length === 1 && currentSelections[0].templateId === null) {
        const activePlan = plans.find((p) => p.isActive) || plans[0];
        this.weeklyPlanSelections.set([
          { rowId: 'row-init', templateId: activePlan.id, quantity: 1 },
        ]);
      }
    });

    // Reaccionar si se pasa initialDish o initialWeeklyPlanId al abrir el drawer:
    // Siempre mostrar primero la pantalla de configuración (semanas, días o porciones)
    effect(() => {
      const open = this.isOpen();
      const d = this.initialDish();
      const planId = this.initialWeeklyPlanId();
      if (open && d) {
        this.selectedDish.set(d);
        this.dishPortions.set(1);
        this.selectedMode.set('receta');
        this.currentStep.set('configure');
      } else if (open && planId) {
        this.selectedDish.set(null);
        this.selectedMode.set('semanal');
        this.weeklyPlanSelections.set([{ rowId: 'row-init', templateId: planId, quantity: 1 }]);
        this.selectedDays.set([0, 1, 2, 3, 4, 5, 6]);
        this.currentStep.set('configure');
      } else if (open) {
        this.selectedDish.set(null);
        this.selectedMode.set('semanal');
        this.currentStep.set('configure');
      } else if (!d) {
        this.selectedDish.set(null);
        if (this.selectedMode() === 'receta') {
          this.selectedMode.set('semanal');
          this.currentStep.set('configure');
        }
      }
    });
  }

  // Métodos de navegación
  close() {
    this.isOpen.set(false);
    if (this.selectedMode() === 'receta') {
      this.selectedDish.set(null);
      this.selectedMode.set('semanal');
      this.currentStep.set('configure');
    }
  }

  backToConfigure() {
    this.currentStep.set('configure');
  }

  onAccordionChange(value: string | number | string[] | number[] | undefined | null) {
    if (value) {
      const rawValue = Array.isArray(value) ? value[0] : value;
      const mode = String(rawValue);
      if (mode === 'semanal' || mode === 'receta') {
        this.selectedMode.set(mode);
      }
    }
  }

  // ==========================================
  // FILAS DEL CONSTRUCTOR SEMANAL
  // ==========================================
  addWeeklyPlanRow() {
    const plans = this.weekAssignments();
    const defaultTemplateId = plans.length > 0 ? plans[0].id : null;
    this.weeklyPlanSelections.update((rows) => [
      ...rows,
      { rowId: `row-${Date.now()}`, templateId: defaultTemplateId, quantity: 1 },
    ]);
  }

  removeWeeklyPlanRow(rowId: string) {
    this.weeklyPlanSelections.update((rows) => rows.filter((r) => r.rowId !== rowId));
  }

  updateWeeklyPlanTemplate(rowId: string, templateId: string) {
    this.weeklyPlanSelections.update((rows) =>
      rows.map((r) => (r.rowId === rowId ? { ...r, templateId } : r))
    );
  }

  updateWeeklyPlanQuantity(rowId: string, delta: number) {
    this.weeklyPlanSelections.update((rows) =>
      rows.map((r) => {
        if (r.rowId === rowId) {
          return { ...r, quantity: Math.max(1, r.quantity + delta) };
        }
        return r;
      })
    );
  }

  // ==========================================
  // SELECTOR DE DÍAS (CHIPS + PRESETS)
  // ==========================================
  isDaySelected(idx: number): boolean {
    return this.selectedDays().includes(idx);
  }

  toggleDay(idx: number): void {
    const curr = this.selectedDays();
    if (curr.includes(idx)) {
      if (curr.length <= 1) return;
      this.selectedDays.set(curr.filter((d) => d !== idx));
    } else {
      this.selectedDays.set([...curr, idx].sort((a, b) => a - b));
    }
  }

  setDaysPreset(days: number[]): void {
    this.selectedDays.set([...days].sort((a, b) => a - b));
  }

  isPresetActive(days: number[]): boolean {
    const curr = this.selectedDays();
    return curr.length === days.length && days.every((d) => curr.includes(d));
  }

  // ==========================================
  // GENERACIÓN DE LISTAS
  // ==========================================
  generateList() {
    if (this.selectedMode() === 'semanal') {
      this.generateFromWeekly();
    } else if (this.selectedMode() === 'receta' && this.selectedDish()) {
      this.generateFromSingleDish(this.selectedDish()!, this.dishPortions());
    }
  }

  generateFromWeekly() {
    const validSelections = this.weeklyPlanSelections().filter((s) => s.templateId !== null);
    if (validSelections.length === 0) return;

    const activeDaySet = new Set(this.selectedDays());
    const filteredPlans: WeeklyTemplate[] = this.weekAssignments().map((plan) => ({
      ...plan,
      assignments: (plan.assignments || []).filter((_, idx) => activeDaySet.has(idx)),
    }));

    const result = generateShoppingListFromWeeklyPlans(
      filteredPlans,
      validSelections as WeeklyPlanSelectionInput[],
      this.availableMenus()
    );

    if (activeDaySet.size < 7) {
      const daysLabel = this.dayChips
        .filter((c) => activeDaySet.has(c.idx))
        .map((c) => c.label)
        .join(', ');
      result.subtitle = `${result.subtitle || 'Plan semanal'} · ${activeDaySet.size} días (${daysLabel})`;
    }

    this.activeResult.set(result);
    this.selectedCategoryFilter.set('TODOS');
    this.searchQuery.set('');
    this.currentStep.set('result');
  }

  generateFromSingleDish(dish: DishItem, portions: number) {
    const result = generateShoppingListFromDish(dish, portions);
    this.activeResult.set(result);
    this.selectedCategoryFilter.set('TODOS');
    this.searchQuery.set('');
    this.currentStep.set('result');
  }

  // ==========================================
  // FILTRADO Y CHECKLIST EN VISTA DE RESULTADO
  // ==========================================
  filteredItems = computed(() => {
    const res = this.activeResult();
    if (!res) return [];

    const cat = this.selectedCategoryFilter();
    const query = this.searchQuery();

    return res.items.filter((item) => {
      const matchCat = cat === 'TODOS' || item.category === cat;
      const matchQuery = matchesNormalizedSearch(item.name, query);
      return matchCat && matchQuery;
    });
  });

  checkedCount = computed(() => {
    const res = this.activeResult();
    if (!res) return 0;
    return res.items.filter((i) => i.checked).length;
  });

  progressPercent = computed(() => {
    const res = this.activeResult();
    if (!res || res.totalUniqueItems === 0) return 0;
    return Math.round((this.checkedCount() / res.totalUniqueItems) * 100);
  });

  toggleItemChecked(item: AggregatedShoppingItem) {
    this.activeResult.update((res) => {
      if (!res) return null;
      return {
        ...res,
        items: res.items.map((i) => (i.id === item.id ? { ...i, checked: !i.checked } : i)),
      };
    });
  }

  markAll(status: boolean) {
    this.activeResult.update((res) => {
      if (!res) return null;
      return {
        ...res,
        items: res.items.map((i) => ({ ...i, checked: status })),
      };
    });
  }

  // ==========================================
  // ACCIONES: COPIAR Y EXPORTAR PDF
  // ==========================================
  async copyToClipboard() {
    const res = this.activeResult();
    if (!res) return;

    const text = formatShoppingListAsText(res);
    try {
      await navigator.clipboard.writeText(text);
      this.copyFeedback.set('¡Copiado para WhatsApp y Notas!');
      setTimeout(() => this.copyFeedback.set(null), 3000);
    } catch {
      this.copyFeedback.set('Error al copiar');
      setTimeout(() => this.copyFeedback.set(null), 3000);
    }
  }

  private buildPdfBranding(): ShoppingListPdfBranding {
    const athlete = this.athleteService.currentAthlete();
    const kin = athlete?.kin || null;

    const coachNamesSet = new Set<string>();
    if (kin?.head_coach_name) {
      coachNamesSet.add(String(kin.head_coach_name).trim());
    }
    for (const inst of kin?.instructors || []) {
      const full = [inst.first_name, inst.last_name].filter(Boolean).join(' ').trim();
      const label = full || (inst.username ? `@${inst.username}` : '');
      if (label) coachNamesSet.add(label);
    }

    const athleteFullName =
      [athlete?.first_name, athlete?.last_name].filter(Boolean).join(' ').trim() || athlete?.username || null;

    return {
      kinName: kin?.team_name || null,
      kinLogoUrl: kin?.team_logo_url || null,
      intakeIconUrl: kin?.intake_icon_url || '/icons/intake-active.png',
      mealsBannerUrl: kin?.meals_banner_url || kin?.header_image_url || null,
      primaryColor: kin?.primary_color || this.themeService.kinPrimaryColor() || '#F59E0B',
      secondaryColor: kin?.secondary_color || this.themeService.kinSecondaryColor() || '#10B981',
      coachNames: Array.from(coachNamesSet),
      athleteName: athleteFullName,
    };
  }

  /**
   * Descarga directa del archivo PDF en el sistema (Desktop / PC / Navegador estándar).
   * En navegadores modernos con soporte de File System Access API (Chrome/Edge en Desktop)
   * permite abrir el diálogo nativo de "Guardar como..." para elegir la carpeta.
   * Si no, utiliza descarga automática directa con Blob URL. NUNCA abre el panel de compartir en PC.
   */
  async downloadPdf() {
    const res = this.activeResult();
    if (!res) return;

    this.isGeneratingPdf.set(true);
    try {
      const branding = this.buildPdfBranding();
      const doc = await generateShoppingListPdf(res, branding);
      const slug = (branding.kinName || 'awakin').toLowerCase().replace(/[^a-z0-9]+/g, '-');
      const fileName = `lista-compras-${slug}-${Date.now()}.pdf`;
      const blob = doc.output('blob');

      // 1. En Desktop: Intentar diálogo nativo "Guardar como..." si está disponible (File System Access API)
      if ('showSaveFilePicker' in window && !this.canShare()) {
        try {
          const handle = await (window as any).showSaveFilePicker({
            suggestedName: fileName,
            types: [
              {
                description: 'Documento PDF (*.pdf)',
                accept: { 'application/pdf': ['.pdf'] },
              },
            ],
          });
          const writable = await handle.createWritable();
          await writable.write(blob);
          await writable.close();
          this.copyFeedback.set('¡PDF guardado correctamente!');
          setTimeout(() => this.copyFeedback.set(null), 3000);
          this.isGeneratingPdf.set(false);
          return;
        } catch (pickerErr: any) {
          // Si el usuario canceló el selector nativo "Guardar como...", no forzar descarga
          if (pickerErr.name === 'AbortError') {
            this.isGeneratingPdf.set(false);
            return;
          }
          console.warn('Fallback de showSaveFilePicker a descarga directa:', pickerErr);
        }
      }

      // 2. Descarga estándar directa mediante Blob URL y enlace temporal
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = fileName;
      a.rel = 'noopener';
      document.body.appendChild(a);
      a.click();
      setTimeout(() => {
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
      }, 500);

      this.copyFeedback.set('¡Descarga de PDF iniciada!');
      setTimeout(() => this.copyFeedback.set(null), 3000);
    } catch (e) {
      console.error('Error generando o descargando PDF:', e);
    } finally {
      this.isGeneratingPdf.set(false);
    }
  }

  /**
   * Comparte el archivo PDF mediante el Share Sheet nativo en dispositivos móviles (WhatsApp, Correo, etc.)
   */
  async sharePdf() {
    const res = this.activeResult();
    if (!res) return;

    this.isGeneratingPdf.set(true);
    try {
      const branding = this.buildPdfBranding();
      const doc = await generateShoppingListPdf(res, branding);
      const slug = (branding.kinName || 'awakin').toLowerCase().replace(/[^a-z0-9]+/g, '-');
      const fileName = `lista-compras-${slug}-${Date.now()}.pdf`;
      const blob = doc.output('blob');
      const file = new File([blob], fileName, { type: 'application/pdf' });

      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({
          files: [file],
          title: res.title,
          text: `Lista de compras calculada en Awakin Protocol (${res.totalUniqueItems} ingredientes).`,
        });
      } else {
        await this.downloadPdf();
      }
    } catch (e: any) {
      if (e.name !== 'AbortError') {
        console.error('Error compartiendo PDF:', e);
      }
    } finally {
      this.isGeneratingPdf.set(false);
    }
  }

  // Alias retrocompatible
  async downloadOrSharePdf() {
    return this.downloadPdf();
  }
}
