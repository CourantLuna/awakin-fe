import { Component, EventEmitter, Input, Output } from '@angular/core';
import { CommonModule } from '@angular/common';
import { PrimeNGModule } from '../../../../shared/prime-ng.module';
import {
  ActiveSupplementGuide,
  SupplementTimingGroup,
} from '../../../../core/services/supplement.service';
import {
  SUPPLEMENT_FREQUENCY_LABELS,
  exportClientSupplementGuidePdf,
} from '../../../../core/helpers/supplement-guide-pdf.helper';

@Component({
  selector: 'app-supplement-guide-drawer',
  standalone: true,
  imports: [CommonModule, PrimeNGModule],
  template: `
    <p-drawer
      [visible]="visible"
      (visibleChange)="visibleChange.emit($event)"
      position="bottom"
      [modal]="true"
      [style]="{ height: '88vh', maxWidth: '520px', margin: '0 auto', borderTopLeftRadius: '1.75rem', borderTopRightRadius: '1.75rem' }"
      [showCloseIcon]="false"
    >
      @if (guide) {
        <div class="flex flex-col h-full bg-white text-stone-900">
          <!-- Header -->
          <div class="px-4 pt-3 pb-3 border-b border-stone-100 flex items-start justify-between gap-3 shrink-0">
            <div class="min-w-0">
              <span class="inline-block px-2 py-0.5 rounded-full bg-amber-50 border border-amber-200 text-amber-700 text-[9px] font-black uppercase tracking-wider">
                {{ guide.goal_tag || 'GUÍA DE SUPLEMENTACIÓN' }}
              </span>
              <h2 class="text-base font-black text-stone-900 mt-1 leading-tight">{{ guide.name }}</h2>
              @if (guide.start_date) {
                <p class="text-[10px] font-semibold text-stone-400 mt-0.5">
                  Vigencia: {{ guide.start_date }} {{ guide.end_date ? 'al ' + guide.end_date : 'en adelante' }}
                </p>
              }
            </div>
            <button
              type="button"
              (click)="visibleChange.emit(false)"
              class="w-8 h-8 rounded-full bg-stone-100 text-stone-600 flex items-center justify-center shrink-0 cursor-pointer"
            >
              <i class="pi pi-times text-xs"></i>
            </button>
          </div>

          <!-- Body -->
          <div class="flex-1 overflow-y-auto px-4 py-4 space-y-4">
            @if (guide.description || guide.notes) {
              <div class="rounded-2xl bg-amber-50/70 border border-amber-200/70 p-3.5 space-y-1.5">
                @if (guide.description) {
                  <p class="text-xs text-stone-700 leading-relaxed">{{ guide.description }}</p>
                }
                @if (guide.notes) {
                  <p class="text-[11px] font-bold text-amber-900 leading-relaxed">
                    <i class="pi pi-info-circle text-xs mr-1"></i>{{ guide.notes }}
                  </p>
                }
              </div>
            }

            @for (group of groupedItems; track group.timing) {
              <div class="space-y-2">
                <div class="flex items-center gap-2">
                  <span class="w-2 h-2 rounded-full bg-kin-primary"></span>
                  <h3 class="text-[11px] font-black uppercase tracking-widest text-stone-700">
                    {{ group.label }}
                  </h3>
                  <span class="text-[10px] font-bold text-stone-400">({{ group.items.length }})</span>
                </div>

                @for (item of group.items; track item.supplement_id) {
                  <div class="rounded-2xl border border-stone-200/80 bg-white p-3.5 shadow-2xs space-y-2">
                    <div class="flex items-start gap-3">
                      @if (item.image_url) {
                        <img
                          [src]="item.image_url"
                          [alt]="item.name"
                          class="w-12 h-12 rounded-xl object-cover border border-stone-200 shrink-0 bg-stone-50"
                        />
                      } @else {
                        <div class="w-12 h-12 rounded-xl bg-amber-50 border border-amber-200/60 text-amber-600 flex items-center justify-center shrink-0">
                          <i class="pi pi-sparkles text-base"></i>
                        </div>
                      }

                      <div class="min-w-0 flex-1">
                        <div class="flex items-start justify-between gap-2">
                          <h4 class="text-xs font-black text-stone-900 leading-snug">{{ item.name }}</h4>
                          <span
                            class="px-2 py-0.5 rounded-full text-[9px] font-black uppercase shrink-0"
                            [ngClass]="
                              item.priority === 'OPCIONAL'
                                ? 'bg-stone-100 text-stone-500'
                                : 'bg-amber-100 text-amber-800'
                            "
                          >
                            {{ item.priority === 'OPCIONAL' ? 'Opcional' : 'Esencial' }}
                          </span>
                        </div>
                        <p class="text-[11px] font-bold text-kin-primary mt-0.5">
                          {{ item.dose }} • {{ getFrequencyLabel(item.frequency) }}
                        </p>
                      </div>
                    </div>

                    @if (item.description) {
                      <p class="text-[11px] text-stone-600 leading-relaxed">{{ item.description }}</p>
                    }

                    @if (item.coach_notes) {
                      <div class="rounded-xl bg-stone-50 border border-stone-200/70 px-2.5 py-1.5 text-[11px] font-semibold text-stone-700">
                        <span class="font-black text-stone-900">Coach:</span> {{ item.coach_notes }}
                      </div>
                    }

                    @if (item.precautions) {
                      <p class="text-[10px] text-stone-400 leading-snug">
                        <i class="pi pi-exclamation-circle text-[10px] mr-1"></i>{{ item.precautions }}
                      </p>
                    }

                    @if (item.recommended_url) {
                      <a
                        [href]="item.recommended_url"
                        target="_blank"
                        rel="noopener noreferrer"
                        class="inline-flex items-center gap-1.5 text-[11px] font-black text-kin-primary hover:underline pt-0.5"
                      >
                        <i class="pi pi-external-link text-[10px]"></i>
                        <span>Ver producto recomendado</span>
                      </a>
                    }
                  </div>
                }
              </div>
            }
          </div>

          <!-- Footer PDF -->
          <div class="px-4 py-3 border-t border-stone-100 bg-white shrink-0">
            <button
              type="button"
              (click)="downloadPdf()"
              class="w-full py-3 rounded-2xl bg-stone-900 hover:bg-stone-800 text-white text-xs font-black flex items-center justify-center gap-2 cursor-pointer transition-all"
            >
              <i class="pi pi-file-pdf text-sm text-amber-400"></i>
              <span>DESCARGAR GUÍA EN PDF</span>
            </button>
          </div>
        </div>
      }
    </p-drawer>
  `,
})
export class SupplementGuideDrawerComponent {
  @Input() visible = false;
  @Input() guide: ActiveSupplementGuide | null = null;
  @Input() groupedItems: SupplementTimingGroup[] = [];
  @Input() athleteName = '';
  @Input() kinName = '';
  @Input() kinLogoUrl = '';
  @Input() coachName = '';
  @Input() primaryColor = '';
  @Input() secondaryColor = '';
  @Output() visibleChange = new EventEmitter<boolean>();

  public getFrequencyLabel(freq: string): string {
    return SUPPLEMENT_FREQUENCY_LABELS[freq] || freq || 'Diario';
  }

  public downloadPdf(): void {
    if (!this.guide) return;
    void exportClientSupplementGuidePdf(
      {
        name: this.guide.name,
        description: this.guide.description,
        goal_tag: this.guide.goal_tag,
        notes: this.guide.notes,
        athleteName: this.athleteName || null,
        start_date: this.guide.start_date,
        end_date: this.guide.end_date,
        items: this.guide.items.map((it) => ({
          name: it.name,
          category: it.category,
          format: it.format,
          dose: it.dose,
          timing: it.timing,
          frequency: it.frequency,
          priority: it.priority,
          coach_notes: it.coach_notes,
          precautions: it.precautions,
        })),
      },
      {
        kinName: this.kinName || 'AWAKIN',
        kinLogoUrl: this.kinLogoUrl || null,
        coachName: this.coachName || null,
        awakinIntakeIconUrl: '/icons/intake-active.png',
        primaryColor: this.primaryColor || undefined,
        secondaryColor: this.secondaryColor || undefined,
      }
    );
  }
}
