import { Component, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import {
  AppNotificationItem,
  PushNotificationService,
} from '../../../core/services/push-notification.service';

@Component({
  selector: 'app-notification-center',
  standalone: true,
  imports: [CommonModule, FormsModule],
  template: `
    <!-- DRAWER DEL CENTRO DE NOTIFICACIONES -->
    @if (push.drawerOpen()) {
      <div
        class="fixed inset-0 z-[1050] bg-black/55 backdrop-blur-xs flex justify-end animate-fadeIn"
        (click)="push.closeDrawer()"
      >
        <div
          class="w-full max-w-md h-full bg-white dark:bg-stone-950 text-stone-900 dark:text-stone-100 shadow-2xl flex flex-col overflow-hidden"
          (click)="$event.stopPropagation()"
        >
          <!-- Header -->
          <div class="px-5 pt-5 pb-3 border-b border-stone-200 dark:border-stone-800 flex items-center justify-between gap-3">
            <div>
              <h2 class="text-base font-black uppercase tracking-tight">Notificaciones</h2>
              <p class="text-[11px] text-stone-500 dark:text-stone-400">
                Avisos de tu coach y recordatorios diarios
              </p>
            </div>
            <button
              type="button"
              (click)="push.closeDrawer()"
              class="w-9 h-9 rounded-full bg-stone-100 dark:bg-stone-800 hover:bg-stone-200 dark:hover:bg-stone-700 flex items-center justify-center cursor-pointer"
            >
              <i class="pi pi-times text-xs"></i>
            </button>
          </div>

          <!-- Tabs -->
          <div class="px-5 pt-3 pb-2 flex items-center gap-2 border-b border-stone-100 dark:border-stone-800/80">
            <button
              type="button"
              (click)="push.activeTab.set('inbox')"
              class="flex-1 py-2 rounded-xl text-xs font-black uppercase tracking-wider transition-all cursor-pointer"
              [ngClass]="
                push.activeTab() === 'inbox'
                  ? 'bg-stone-900 text-white dark:bg-awakin-sun dark:text-stone-950'
                  : 'bg-stone-100 dark:bg-stone-900 text-stone-500'
              "
            >
              Bandeja
              @if (push.unreadCount() > 0) {
                <span class="ml-1 opacity-80">({{ push.unreadCount() }})</span>
              }
            </button>
            <button
              type="button"
              (click)="push.activeTab.set('settings')"
              class="flex-1 py-2 rounded-xl text-xs font-black uppercase tracking-wider transition-all cursor-pointer"
              [ngClass]="
                push.activeTab() === 'settings'
                  ? 'bg-stone-900 text-white dark:bg-awakin-sun dark:text-stone-950'
                  : 'bg-stone-100 dark:bg-stone-900 text-stone-500'
              "
            >
              Ajustes Push
            </button>
          </div>

          <!-- Status Banner -->
          @if (push.statusBanner(); as banner) {
            <div
              class="mx-4 mt-3 px-3.5 py-2.5 rounded-xl text-xs font-bold border"
              [ngClass]="
                banner.isError
                  ? 'bg-rose-50 dark:bg-rose-950/50 border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300'
                  : 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300'
              "
            >
              {{ banner.text }}
            </div>
          }

          <!-- TAB 1: BANDEJA -->
          @if (push.activeTab() === 'inbox') {
            <div class="flex-1 overflow-y-auto p-4 space-y-3">
              <!-- CTA para activar Web Push si aún no está suscrito -->
              @if (!push.isSubscribed() && push.permissionState() !== 'denied') {
                <div class="p-3.5 rounded-2xl bg-amber-50 dark:bg-awakin-sun/10 border border-amber-200 dark:border-awakin-sun/30 space-y-2.5">
                  <div class="flex items-start gap-2.5">
                    <div class="w-8 h-8 rounded-xl bg-awakin-sun/20 text-awakin-sun flex items-center justify-center shrink-0">
                      <i class="pi pi-mobile text-sm"></i>
                    </div>
                    <div class="min-w-0 flex-1">
                      <p class="text-xs font-black text-stone-900 dark:text-white">
                        Recibe alertas en tu teléfono
                      </p>
                      @if (push.isIosNonStandalone()) {
                        <p class="text-[11px] text-stone-600 dark:text-stone-300 mt-0.5 leading-snug">
                          En iPhone: pulsa <strong>Compartir → Agregar a inicio</strong> y abre AWAKIN desde el ícono para activar notificaciones push.
                        </p>
                      } @else {
                        <p class="text-[11px] text-stone-600 dark:text-stone-300 mt-0.5 leading-snug">
                          Entérate al instante cuando tu coach actualice tu plan o te recuerde entrenar.
                        </p>
                      }
                    </div>
                  </div>
                  @if (!push.isIosNonStandalone()) {
                    <button
                      type="button"
                      (click)="push.enablePush()"
                      [disabled]="push.isSubscribing()"
                      class="w-full py-2 rounded-xl bg-awakin-sun hover:bg-awakin-sun-dim text-white text-[11px] font-black uppercase tracking-wider cursor-pointer disabled:opacity-50"
                    >
                      {{ push.isSubscribing() ? 'Activando...' : 'Activar notificaciones push' }}
                    </button>
                  }
                </div>
              }

              @if (push.unreadCount() > 0) {
                <div class="flex justify-end">
                  <button
                    type="button"
                    (click)="push.markAllAsRead()"
                    class="text-[11px] font-bold text-awakin-sun hover:underline cursor-pointer"
                  >
                    Marcar todas como leídas
                  </button>
                </div>
              }

              @if (push.isLoadingInbox() && push.notifications().length === 0) {
                <div class="py-12 text-center text-xs text-stone-400">Cargando notificaciones...</div>
              } @else if (push.notifications().length === 0) {
                <div class="py-14 text-center space-y-2">
                  <div class="w-12 h-12 mx-auto rounded-2xl bg-stone-100 dark:bg-stone-900 flex items-center justify-center text-stone-400">
                    <i class="pi pi-bell text-xl"></i>
                  </div>
                  <p class="text-xs font-bold text-stone-500">No tienes notificaciones todavía</p>
                  <p class="text-[11px] text-stone-400">
                    Aquí verás avisos de tus planes, aprobaciones y recordatorios diarios.
                  </p>
                </div>
              } @else {
                @for (item of push.notifications(); track item.id) {
                  <button
                    type="button"
                    (click)="push.openNotification(item)"
                    class="w-full text-left p-3.5 rounded-2xl border transition-all flex items-start gap-3 cursor-pointer"
                    [ngClass]="
                      item.is_read
                        ? 'bg-white dark:bg-stone-900/40 border-stone-200/70 dark:border-stone-800/80 opacity-80'
                        : 'bg-amber-50/50 dark:bg-stone-900 border-awakin-sun/35 shadow-xs'
                    "
                  >
                    <div
                      class="w-9 h-9 rounded-xl flex items-center justify-center shrink-0"
                      [ngClass]="iconBgClass(item.type)"
                    >
                      <i class="pi text-sm" [ngClass]="iconName(item.type)"></i>
                    </div>
                    <div class="min-w-0 flex-1">
                      <div class="flex items-center justify-between gap-2">
                        <span class="text-xs font-black text-stone-900 dark:text-white truncate">
                          {{ item.title }}
                        </span>
                        @if (!item.is_read) {
                          <span class="w-2 h-2 rounded-full bg-awakin-sun shrink-0"></span>
                        }
                      </div>
                      <p class="text-[11px] text-stone-600 dark:text-stone-300 mt-0.5 leading-snug">
                        {{ item.body }}
                      </p>
                      <span class="text-[10px] text-stone-400 mt-1.5 block">
                        {{ formatRelative(item.created_at) }}
                      </span>
                    </div>
                  </button>
                }
              }
            </div>
          }

          <!-- TAB 2: AJUSTES NIVEL 2 -->
          @if (push.activeTab() === 'settings') {
            <div class="flex-1 overflow-y-auto p-4 space-y-4">
              <!-- Estado Push del dispositivo -->
              <div class="p-4 rounded-2xl bg-stone-50 dark:bg-stone-900 border border-stone-200 dark:border-stone-800 space-y-3">
                <div class="flex items-center justify-between gap-2">
                  <div>
                    <div class="text-xs font-black uppercase tracking-tight">Push en este teléfono</div>
                    <div class="text-[11px] text-stone-500">
                      @if (push.isSubscribed()) {
                        Activo · Recibirás alertas incluso con la app cerrada
                      } @else if (push.permissionState() === 'denied') {
                        Bloqueado en ajustes del navegador
                      } @else {
                        Desactivado en este dispositivo
                      }
                    </div>
                  </div>
                  @if (push.isSubscribed()) {
                    <button
                      type="button"
                      (click)="push.disablePush()"
                      [disabled]="push.isSubscribing()"
                      class="px-3 py-1.5 rounded-xl bg-stone-200 dark:bg-stone-800 text-stone-700 dark:text-stone-200 text-[11px] font-black cursor-pointer"
                    >
                      Pausar
                    </button>
                  } @else {
                    <button
                      type="button"
                      (click)="push.enablePush()"
                      [disabled]="push.isSubscribing()"
                      class="px-3 py-1.5 rounded-xl bg-awakin-sun text-white text-[11px] font-black cursor-pointer"
                    >
                      Activar
                    </button>
                  }
                </div>

                <button
                  type="button"
                  (click)="push.sendTestPush()"
                  class="w-full py-2 rounded-xl border border-stone-300 dark:border-stone-700 hover:bg-stone-100 dark:hover:bg-stone-800 text-[11px] font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <i class="pi pi-send text-[10px]"></i>
                  <span>Enviar notificación de prueba</span>
                </button>
              </div>

              <!-- Preferencias Nivel 2 -->
              @if (push.preferences(); as prefs) {
                <div class="space-y-3">
                  <div class="text-[10px] font-black uppercase tracking-widest text-stone-400 px-1">
                    Recordatorios Inteligentes (Nivel 2)
                  </div>

                  <!-- 1. Entrenamiento -->
                  <div class="p-3.5 rounded-2xl border border-stone-200 dark:border-stone-800 space-y-2.5">
                    <label class="flex items-center justify-between gap-3 cursor-pointer">
                      <div>
                        <div class="text-xs font-black">Entrenamiento del día</div>
                        <div class="text-[11px] text-stone-500">Si no registras tu sesión a tu hora habitual</div>
                      </div>
                      <input
                        type="checkbox"
                        [ngModel]="prefs.workout_reminder"
                        (ngModelChange)="push.savePreferences({ workout_reminder: $event })"
                        class="w-4 h-4 accent-amber-500 cursor-pointer"
                      />
                    </label>
                    @if (prefs.workout_reminder) {
                      <div class="flex items-center justify-between text-[11px] pt-1 border-t border-stone-100 dark:border-stone-800">
                        <span class="text-stone-500 font-semibold">Hora del recordatorio</span>
                        <select
                          [ngModel]="prefs.preferred_workout_hour"
                          (ngModelChange)="push.savePreferences({ preferred_workout_hour: +$event })"
                          class="bg-stone-100 dark:bg-stone-800 rounded-lg px-2 py-1 text-xs font-bold"
                        >
                          @for (h of workoutHours; track h) {
                            <option [value]="h">{{ formatHour(h) }}</option>
                          }
                        </select>
                      </div>
                    }
                  </div>

                  <!-- 2. Comidas -->
                  <div class="p-3.5 rounded-2xl border border-stone-200 dark:border-stone-800 space-y-2.5">
                    <label class="flex items-center justify-between gap-3 cursor-pointer">
                      <div>
                        <div class="text-xs font-black">Registro de comidas</div>
                        <div class="text-[11px] text-stone-500">Recordatorio diario si aún no subes tus comidas</div>
                      </div>
                      <input
                        type="checkbox"
                        [ngModel]="prefs.meal_reminder"
                        (ngModelChange)="push.savePreferences({ meal_reminder: $event })"
                        class="w-4 h-4 accent-amber-500 cursor-pointer"
                      />
                    </label>
                    @if (prefs.meal_reminder) {
                      <div class="flex items-center justify-between text-[11px] pt-1 border-t border-stone-100 dark:border-stone-800">
                        <span class="text-stone-500 font-semibold">Hora del recordatorio</span>
                        <select
                          [ngModel]="prefs.preferred_meal_hour"
                          (ngModelChange)="push.savePreferences({ preferred_meal_hour: +$event })"
                          class="bg-stone-100 dark:bg-stone-800 rounded-lg px-2 py-1 text-xs font-bold"
                        >
                          @for (h of mealHours; track h) {
                            <option [value]="h">{{ formatHour(h) }}</option>
                          }
                        </select>
                      </div>
                    }
                  </div>

                  <!-- 3. Check-in semanal -->
                  <div class="p-3.5 rounded-2xl border border-stone-200 dark:border-stone-800 space-y-2.5">
                    <label class="flex items-center justify-between gap-3 cursor-pointer">
                      <div>
                        <div class="text-xs font-black">Check-in semanal</div>
                        <div class="text-[11px] text-stone-500">Recordatorio para actualizar peso y medidas</div>
                      </div>
                      <input
                        type="checkbox"
                        [ngModel]="prefs.weekly_checkin"
                        (ngModelChange)="push.savePreferences({ weekly_checkin: $event })"
                        class="w-4 h-4 accent-amber-500 cursor-pointer"
                      />
                    </label>
                    @if (prefs.weekly_checkin) {
                      <div class="flex items-center justify-between text-[11px] pt-1 border-t border-stone-100 dark:border-stone-800">
                        <span class="text-stone-500 font-semibold">Día de check-in (9:00 AM)</span>
                        <select
                          [ngModel]="prefs.weekly_checkin_day"
                          (ngModelChange)="push.savePreferences({ weekly_checkin_day: +$event })"
                          class="bg-stone-100 dark:bg-stone-800 rounded-lg px-2 py-1 text-xs font-bold"
                        >
                          @for (d of weekDays; track d.value) {
                            <option [value]="d.value">{{ d.label }}</option>
                          }
                        </select>
                      </div>
                    }
                  </div>

                  <!-- 4. Streak Saver -->
                  <div class="p-3.5 rounded-2xl border border-stone-200 dark:border-stone-800">
                    <label class="flex items-center justify-between gap-3 cursor-pointer">
                      <div>
                        <div class="text-xs font-black">Protector de racha</div>
                        <div class="text-[11px] text-stone-500">Aviso a las 8:00 PM si tu racha diaria está en riesgo</div>
                      </div>
                      <input
                        type="checkbox"
                        [ngModel]="prefs.streak_saver"
                        (ngModelChange)="push.savePreferences({ streak_saver: $event })"
                        class="w-4 h-4 accent-amber-500 cursor-pointer"
                      />
                    </label>
                  </div>
                </div>
              }
            </div>
          }
        </div>
      </div>
    }
  `,
})
export class NotificationCenterComponent {
  public readonly push = inject(PushNotificationService);

  workoutHours = [6, 7, 8, 9, 10, 11, 12, 14, 15, 16, 17, 18, 19, 20, 21];
  mealHours = [8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20];
  weekDays = [
    { value: 0, label: 'Domingo' },
    { value: 1, label: 'Lunes' },
    { value: 2, label: 'Martes' },
    { value: 3, label: 'Miércoles' },
    { value: 4, label: 'Jueves' },
    { value: 5, label: 'Viernes' },
    { value: 6, label: 'Sábado' },
  ];

  formatHour(h: number): string {
    const suffix = h >= 12 ? 'PM' : 'AM';
    const hr12 = h % 12 === 0 ? 12 : h % 12;
    return `${hr12}:00 ${suffix}`;
  }

  iconName(type: string): string {
    switch (type) {
      case 'KIN_APPROVED':
        return 'pi-verified';
      case 'NEW_FOLLOWER':
        return 'pi-user-plus';
      case 'NUTRITION_PLAN_ASSIGNED':
      case 'NUTRITION_PROTOCOL_UPDATED':
      case 'MEAL_REMINDER':
        return 'pi-apple';
      case 'WORKOUT_PLAN_ASSIGNED':
      case 'WORKOUT_REMINDER':
        return 'pi-bolt';
      case 'PROGRESS_REVIEWED':
      case 'WEEKLY_CHECKIN':
        return 'pi-chart-line';
      case 'STREAK_SAVER':
        return 'pi-sun';
      default:
        return 'pi-bell';
    }
  }

  iconBgClass(type: string): string {
    switch (type) {
      case 'KIN_APPROVED':
        return 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400';
      case 'NUTRITION_PLAN_ASSIGNED':
      case 'NUTRITION_PROTOCOL_UPDATED':
      case 'MEAL_REMINDER':
        return 'bg-amber-500/15 text-amber-600 dark:text-amber-400';
      case 'WORKOUT_PLAN_ASSIGNED':
      case 'WORKOUT_REMINDER':
        return 'bg-indigo-500/15 text-indigo-600 dark:text-indigo-400';
      case 'PROGRESS_REVIEWED':
      case 'WEEKLY_CHECKIN':
      case 'NEW_FOLLOWER':
        return 'bg-sky-500/15 text-sky-600 dark:text-sky-400';
      case 'STREAK_SAVER':
        return 'bg-rose-500/15 text-rose-600 dark:text-rose-400';
      default:
        return 'bg-stone-500/15 text-stone-600 dark:text-stone-300';
    }
  }

  formatRelative(iso: string): string {
    const d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    const diffMin = Math.floor((Date.now() - d.getTime()) / 60000);
    if (diffMin < 1) return 'Ahora';
    if (diffMin < 60) return `Hace ${diffMin} min`;
    const diffHr = Math.floor(diffMin / 60);
    if (diffHr < 24) return `Hace ${diffHr} h`;
    const diffDays = Math.floor(diffHr / 24);
    if (diffDays < 7) return `Hace ${diffDays} d`;
    return d.toLocaleDateString('es-DO', { day: 'numeric', month: 'short' });
  }
}
