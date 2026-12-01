import { CommonModule } from '@angular/common';
import { Component, computed, effect, inject } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { NetworkStatusService } from '../../core/services/network-status.service';

const MODULE_LABELS: Record<string, string> = {
  intake: 'Nutrición y Registro de Comidas',
  home: 'Awakin Home',
  kin: 'Comunidad Kin',
  avatar: 'Perfil y Avatar',
};

@Component({
  selector: 'app-offline-block',
  standalone: true,
  imports: [CommonModule],
  template: `
    <div class="min-h-dvh bg-stone-50 flex items-center justify-center p-5 pb-28">
      <div class="w-full max-w-md bg-white border border-stone-200 rounded-3xl p-6 sm:p-7 shadow-xl text-center space-y-5">
        <div class="w-16 h-16 mx-auto rounded-2xl bg-amber-50 border border-amber-200 text-amber-600 flex items-center justify-center shadow-xs">
          <i class="pi pi-wifi text-3xl"></i>
        </div>

        <div class="space-y-1.5">
          <span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-amber-100 text-amber-800 text-[10px] font-black uppercase tracking-wider">
            <span class="w-1.5 h-1.5 rounded-full bg-amber-500"></span>
            Sin conexión a internet
          </span>
          <h1 class="text-lg font-black text-stone-900 tracking-tight pt-1">
            {{ moduleLabel() }} requiere internet
          </h1>
          <p class="text-xs text-stone-500 leading-relaxed">
            Este módulo necesita conexión para sincronizar tus datos en tiempo real. Puedes seguir entrenando sin conexión en <strong>Entreno</strong> y se sincronizará al volver la señal.
          </p>
        </div>

        <div class="flex flex-col gap-2.5 pt-1">
          <button
            type="button"
            (click)="goToWorkout()"
            class="w-full py-3 px-4 rounded-2xl bg-stone-900 hover:bg-stone-800 text-white text-xs font-black uppercase tracking-wider flex items-center justify-center gap-2 cursor-pointer transition-all shadow-sm"
          >
            <i class="pi pi-bolt text-amber-400"></i>
            <span>Ir a Entreno (Modo Offline)</span>
          </button>

          <button
            type="button"
            (click)="retry()"
            class="w-full py-2.5 px-4 rounded-2xl bg-stone-100 hover:bg-stone-200 text-stone-700 text-xs font-bold flex items-center justify-center gap-2 cursor-pointer transition-all"
          >
            <i class="pi pi-refresh text-xs"></i>
            <span>Reintentar conexión</span>
          </button>
        </div>
      </div>
    </div>
  `,
})
export class OfflineBlockComponent {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  public readonly network = inject(NetworkStatusService);

  private readonly targetModule = this.route.snapshot.queryParamMap.get('module') || 'home';

  public readonly moduleLabel = computed(
    () => MODULE_LABELS[this.targetModule] || 'Este módulo'
  );

  constructor() {
    effect(() => {
      if (this.network.isOnline()) {
        void this.router.navigate(['/' + this.targetModule]);
      }
    });
  }

  retry(): void {
    if (this.network.checkNow()) {
      void this.router.navigate(['/' + this.targetModule]);
    }
  }

  goToWorkout(): void {
    void this.router.navigate(['/workout']);
  }
}
