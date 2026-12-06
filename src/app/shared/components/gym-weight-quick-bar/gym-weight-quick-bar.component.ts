import { Component, EventEmitter, Input, OnDestroy, OnInit, Output, computed, signal } from '@angular/core';
import { CommonModule } from '@angular/common';

export function getCommercialGymWeights(equipment?: string | null, unit: 'lb' | 'kg' = 'lb'): {
  label: string;
  weights: number[];
  stepSmall: number;
  stepLarge: number;
} {
  const eq = String(equipment || '').toLowerCase();
  const isKg = unit === 'kg';

  if (/dumbbell|mancuerna/.test(eq)) {
    return {
      label: 'Mancuernas',
      weights: isKg
        ? [2, 2.5, 4, 5, 6, 7.5, 8, 10, 12, 12.5, 14, 15, 16, 17.5, 20, 22.5, 25, 27.5, 30, 35, 40]
        : [5, 7.5, 10, 12.5, 15, 17.5, 20, 22.5, 25, 30, 35, 40, 45, 50, 55, 60, 65, 70, 75, 80, 90, 100],
      stepSmall: isKg ? 2 : 2.5,
      stepLarge: 5,
    };
  }

  if (/barbell|smith|ez|trap|barra|ol[ií]mpica/.test(eq)) {
    return {
      label: /smith/.test(eq) ? 'Smith + Discos' : 'Barra + Discos',
      weights: isKg
        ? [20, 25, 30, 35, 40, 45, 50, 60, 70, 80, 90, 100, 110, 120, 140, 160, 180]
        : [45, 55, 65, 75, 85, 95, 115, 135, 155, 165, 185, 205, 225, 245, 275, 315, 365, 405],
      stepSmall: isKg ? 2.5 : 5,
      stepLarge: isKg ? 5 : 10,
    };
  }

  if (/kettlebell|pesa\s*rusa/.test(eq)) {
    return {
      label: 'Kettlebell',
      weights: isKg
        ? [4, 6, 8, 10, 12, 16, 20, 24, 28, 32]
        : [10, 15, 20, 25, 30, 35, 40, 45, 50, 53, 60, 70],
      stepSmall: isKg ? 2 : 5,
      stepLarge: isKg ? 4 : 10,
    };
  }

  return {
    label: /cable|polea/.test(eq) ? 'Polea' : 'Máquina / Discos',
    weights: isKg
      ? [5, 7.5, 10, 12.5, 15, 20, 25, 30, 35, 40, 45, 50, 55, 60, 65, 70, 75, 80, 90, 100, 120]
      : [10, 15, 20, 25, 30, 35, 40, 45, 50, 60, 70, 80, 90, 100, 110, 120, 130, 140, 150, 160, 180, 200],
    stepSmall: isKg ? 2.5 : 5,
    stepLarge: isKg ? 5 : 10,
  };
}

@Component({
  selector: 'app-gym-weight-quick-bar',
  standalone: true,
  imports: [CommonModule],
  template: `
    @if (visible) {
    <div
      class="fixed left-0 right-0 z-[1200] bg-stone-900/95 backdrop-blur-md border-t border-stone-700/80 shadow-2xl px-2.5 py-2 transition-all"
      [style.bottom.px]="bottomOffset()"
      (mousedown)="$event.preventDefault()"
      (touchstart)="$event.stopPropagation()"
    >
      <div class="max-w-3xl mx-auto space-y-1.5">
        <div class="flex items-center justify-between gap-2">
          <div class="flex items-center gap-1.5 min-w-0">
            <span class="px-2 py-0.5 rounded-md bg-amber-500/20 text-amber-300 text-[10px] font-black uppercase tracking-wider shrink-0">
              {{ preset().label }}
            </span>
            <button type="button" (click)="adjust(-preset().stepLarge)"
              class="px-2 py-0.5 rounded-lg bg-stone-800 hover:bg-stone-700 text-stone-200 text-[11px] font-black cursor-pointer">
              -{{ preset().stepLarge }}
            </button>
            <button type="button" (click)="adjust(-preset().stepSmall)"
              class="px-2 py-0.5 rounded-lg bg-stone-800 hover:bg-stone-700 text-stone-200 text-[11px] font-black cursor-pointer">
              -{{ preset().stepSmall }}
            </button>
            <button type="button" (click)="adjust(preset().stepSmall)"
              class="px-2 py-0.5 rounded-lg bg-stone-800 hover:bg-stone-700 text-emerald-300 text-[11px] font-black cursor-pointer">
              +{{ preset().stepSmall }}
            </button>
            <button type="button" (click)="adjust(preset().stepLarge)"
              class="px-2 py-0.5 rounded-lg bg-stone-800 hover:bg-stone-700 text-emerald-300 text-[11px] font-black cursor-pointer">
              +{{ preset().stepLarge }}
            </button>
          </div>

          <div class="flex items-center gap-1.5 shrink-0">
            @if (allowUnitToggle) {
            <button type="button" (click)="toggleUnit()"
              class="px-2.5 py-1 rounded-lg bg-stone-800 hover:bg-stone-700 border border-stone-600 text-white text-[10px] font-black uppercase cursor-pointer">
              {{ unit }}
            </button>
            }
            <button type="button" (click)="dismiss.emit()"
              class="px-2.5 py-1 rounded-lg bg-amber-500 hover:bg-amber-400 text-stone-950 text-[10px] font-black uppercase cursor-pointer">
              Listo
            </button>
          </div>
        </div>

        <div class="flex items-center gap-1.5 overflow-x-auto pb-0.5 no-scrollbar">
          @for (w of preset().weights; track w) {
          <button type="button" (click)="weightSelected.emit(w)"
            class="px-3 py-1.5 rounded-xl text-xs font-black shrink-0 cursor-pointer transition-all active:scale-95 border"
            [ngClass]="currentWeight === w
              ? 'bg-amber-500 text-stone-950 border-amber-400 shadow-sm'
              : 'bg-stone-800 text-white border-stone-700 hover:border-amber-500/60'">
            {{ w }} <span class="text-[9px] opacity-75">{{ unit }}</span>
          </button>
          }
        </div>
      </div>
    </div>
    }
  `,
})
export class GymWeightQuickBarComponent implements OnInit, OnDestroy {
  private _equipment = signal<string | null>(null);
  private _unit = signal<'lb' | 'kg'>('lb');

  @Input() visible = false;
  @Input() currentWeight: number | null = null;
  @Input() allowUnitToggle = true;

  @Input()
  set equipment(val: string | null | undefined) {
    this._equipment.set(val ?? null);
  }
  get equipment(): string | null {
    return this._equipment();
  }

  @Input()
  set unit(val: 'lb' | 'kg') {
    this._unit.set(val === 'kg' ? 'kg' : 'lb');
  }
  get unit(): 'lb' | 'kg' {
    return this._unit();
  }

  @Output() weightSelected = new EventEmitter<number>();
  @Output() unitChanged = new EventEmitter<'lb' | 'kg'>();
  @Output() dismiss = new EventEmitter<void>();

  bottomOffset = signal(0);

  preset = computed(() => getCommercialGymWeights(this._equipment(), this._unit()));

  private readonly onViewportResize = () => {
    if (typeof window === 'undefined' || !window.visualViewport) return;
    const vv = window.visualViewport;
    const offset = Math.max(0, window.innerHeight - vv.height - vv.offsetTop);
    this.bottomOffset.set(Math.round(offset));
  };

  ngOnInit(): void {
    if (typeof window !== 'undefined' && window.visualViewport) {
      window.visualViewport.addEventListener('resize', this.onViewportResize);
      window.visualViewport.addEventListener('scroll', this.onViewportResize);
      this.onViewportResize();
    }
  }

  ngOnDestroy(): void {
    if (typeof window !== 'undefined' && window.visualViewport) {
      window.visualViewport.removeEventListener('resize', this.onViewportResize);
      window.visualViewport.removeEventListener('scroll', this.onViewportResize);
    }
  }

  adjust(delta: number): void {
    const base = Number(this.currentWeight || 0);
    const next = Math.max(0, Math.round((base + delta) * 10) / 10);
    this.weightSelected.emit(next);
  }

  toggleUnit(): void {
    const next = this._unit() === 'lb' ? 'kg' : 'lb';
    this._unit.set(next);
    this.unitChanged.emit(next);
  }
}
