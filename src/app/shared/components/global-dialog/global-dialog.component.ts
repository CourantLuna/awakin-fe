import { Component, HostListener, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { AppDialogService, AppDialogTone } from '../../../core/services/app-dialog.service';

@Component({
  selector: 'app-global-dialog',
  standalone: true,
  imports: [CommonModule],
  template: `
    @if (dialogService.activeDialog(); as dlg) {
      <div
        (click)="dialogService.close(false)"
        class="fixed inset-0 z-[99999] bg-stone-950/65 backdrop-blur-xs flex items-center justify-center p-4 animate-fadeIn"
        role="dialog"
        aria-modal="true"
      >
        <div
          (click)="$event.stopPropagation()"
          class="bg-white rounded-3xl border border-stone-200/90 shadow-2xl max-w-sm w-full p-6 space-y-4 text-center"
        >
          <div
            class="w-14 h-14 mx-auto rounded-2xl border flex items-center justify-center shadow-2xs"
            [ngClass]="getIconBoxClass(dlg.tone)"
          >
            <i class="pi text-2xl" [ngClass]="getIconClass(dlg.tone)"></i>
          </div>

          <div class="space-y-1.5">
            <h3 class="text-base font-black text-stone-900 tracking-tight">
              {{ dlg.title }}
            </h3>
            <p class="text-xs font-medium text-stone-600 leading-relaxed whitespace-pre-line break-words">
              {{ dlg.message }}
            </p>
            @if (dlg.detail) {
              <div
                class="mt-2 px-3 py-2 rounded-xl bg-stone-50 border border-stone-200 text-[11px] font-mono text-stone-700 break-all select-all"
              >
                {{ dlg.detail }}
              </div>
            }
          </div>

          <div class="flex items-center gap-2 pt-2">
            @if (dlg.kind === 'confirm') {
              <button
                type="button"
                (click)="dialogService.close(false)"
                class="flex-1 py-2.5 px-4 rounded-xl bg-stone-100 hover:bg-stone-200 text-stone-700 text-xs font-bold transition-colors cursor-pointer"
              >
                {{ dlg.cancelLabel }}
              </button>
            }
            <button
              type="button"
              (click)="dialogService.close(true)"
              class="flex-1 py-2.5 px-4 rounded-xl text-white text-xs font-black uppercase tracking-wider shadow-sm transition-all active:scale-98 cursor-pointer"
              [ngClass]="getConfirmButtonClass(dlg.tone)"
            >
              {{ dlg.confirmLabel }}
            </button>
          </div>
        </div>
      </div>
    }
  `,
})
export class GlobalDialogComponent {
  public readonly dialogService = inject(AppDialogService);

  @HostListener('document:keydown.escape')
  onEscape(): void {
    if (this.dialogService.activeDialog()) {
      this.dialogService.close(false);
    }
  }

  getIconBoxClass(tone: AppDialogTone): string {
    switch (tone) {
      case 'danger':
      case 'error':
        return 'bg-rose-50 border-rose-200 text-rose-600';
      case 'warning':
        return 'bg-amber-50 border-amber-200 text-amber-600';
      case 'success':
        return 'bg-emerald-50 border-emerald-200 text-emerald-600';
      case 'primary':
      case 'info':
      default:
        return 'bg-stone-100 border-stone-200 text-stone-700';
    }
  }

  getIconClass(tone: AppDialogTone): string {
    switch (tone) {
      case 'danger':
        return 'pi-trash';
      case 'error':
        return 'pi-exclamation-triangle';
      case 'warning':
        return 'pi-exclamation-circle';
      case 'success':
        return 'pi-check-circle';
      case 'primary':
      case 'info':
      default:
        return 'pi-info-circle';
    }
  }

  getConfirmButtonClass(tone: AppDialogTone): string {
    switch (tone) {
      case 'danger':
      case 'error':
        return 'bg-rose-600 hover:bg-rose-700';
      case 'success':
        return 'bg-emerald-600 hover:bg-emerald-700';
      case 'warning':
      case 'primary':
        return 'bg-amber-500 hover:bg-amber-600';
      case 'info':
      default:
        return 'bg-stone-900 hover:bg-stone-800';
    }
  }
}
