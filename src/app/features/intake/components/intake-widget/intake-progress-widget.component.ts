import { Component, input, computed, ElementRef, signal, effect, viewChild } from '@angular/core';
import { CommonModule } from '@angular/common';
import { KinInfo } from '../../../../core/services/athlete.service';

@Component({
  selector: 'app-intake-progress-widget',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './intake-progress-widget.component.html',
})
export class IntakeProgressWidgetComponent {
  consumed = input.required<number>();
  minA = input.required<number>();
  goalB = input.required<number>();
  maintC = input.required<number>();
  protocol = input<string | null>(null);
  showCurves = input<boolean>(true);
  kinData = input<KinInfo | null>(null);

  imgError = signal<boolean>(false);

  hasKin = computed(() => {
    const data = this.kinData();
    return !!data && !!data.id && !!data.team_name;
  });

  kinTeamName = computed(() => {
    return this.kinData()?.team_name?.trim() || '';
  });

  kinCoachName = computed(() => {
    return this.kinData()?.head_coach_name?.trim() || this.kinTeamName();
  });

  kinLogoUrl = computed(() => {
    return this.kinData()?.team_logo_url?.trim() || null;
  });

  hasValidLogo = computed(() => {
    return !!this.kinLogoUrl() && !this.imgError();
  });

  kinInitials = computed(() => {
    const name = this.kinTeamName();
    const words = name.split(/\s+/).filter(Boolean);
    if (words.length >= 2) {
      return (words[0][0] + words[1][0]).toUpperCase();
    }
    return name.slice(0, 3).toUpperCase() || 'KIN';
  });

  onLogoError() {
    this.imgError.set(true);
  }

  constructor() {
    effect(() => {
      // Reintentar cargar si la URL del logo cambia
      this.kinLogoUrl();
      this.imgError.set(false);
    });
  }

  trackPath = viewChild<ElementRef<SVGPathElement>>('trackPath');

  maxLimit = computed(() => {
    const maxlimitProtocol: Record<string, number> = {
      DEFICIT: this.maintC() * 1.33,
      SURPLUS: this.goalB() * 1.33,
      MAINTENANCE: this.maintC() * 1.33,
      RECOMPOSITION: Math.max(this.maintC(), this.goalB()) * 1.33,
    };

    return maxlimitProtocol[this.protocolState()] ?? this.maintC() * 1.33;
  });

  // El porcentaje de llenado del arco
  progressStroke = computed(() => {
    const percentage = Math.min(Math.max(this.consumed(), 0) / this.maxLimit(), 1);
    const totalLength = 280;
    return `${percentage * totalLength}, 1000`;
  });

  // Signal para controlar la alternancia de la pantalla digital
  showTotalMode = signal(false);

  toggleDisplay() {
    this.showTotalMode.update((val) => !val);
  }
  /**
   * getMarkerTransform: Posiciona el palito sobre el arco.
   * Mantiene verticalidad absoluta (0 grados).
   */
  getMarkerTransform(value: number) {
    const trackRef = this.trackPath();
    if (!trackRef) return 'translate(0 0)';

    const path = trackRef.nativeElement;
    const totalLength = path.getTotalLength();

    // Calculamos la distancia basada en el valor actual vs el límite máximo
    const distance = (value / this.maxLimit()) * totalLength;

    // Obtenemos las coordenadas exactas X e Y del path
    const point = path.getPointAtLength(distance);

    // Solo trasladamos al punto (x, y).
    // No aplicamos 'rotate' para que el palito se quede derecho.
    return `translate(${point.x} ${point.y})`;
  }

  // Dentro de la clase IntakeProgressWidgetComponent

  // Determina el estado del protocolo desde Supabase (o inferido como fallback)
  protocolState = computed<'DEFICIT' | 'SURPLUS' | 'MAINTENANCE' | 'RECOMPOSITION'>(() => {
    const explicit = (this.protocol() || '').toUpperCase().trim();
    if (explicit === 'DEFICIT' || explicit === 'SURPLUS' || explicit === 'MAINTENANCE' || explicit === 'RECOMPOSITION') {
      return explicit;
    }
    const diff = this.goalB() - this.maintC();
    if (diff < -50) return 'DEFICIT';
    if (diff > 50) return 'SURPLUS';
    return 'MAINTENANCE';
  });

  getProtocolName() {
    const states: Record<string, string> = {
      DEFICIT: 'Déficit Activo',
      SURPLUS: 'Superávit',
      MAINTENANCE: 'Mantenimiento',
      RECOMPOSITION: 'Recomposición',
    };
    return states[this.protocolState()];
  }

  getProtocolClass() {
    const states: Record<string, string> = {
      DEFICIT: 'bg-emerald-50 border-emerald-100 text-emerald-700',
      SURPLUS: 'bg-amber-50 border-amber-100 text-amber-700',
      MAINTENANCE: 'bg-stone-50 border-stone-100 text-stone-600',
      RECOMPOSITION: 'bg-sky-50 border-sky-100 text-sky-700',
    };
    return states[this.protocolState()];
  }

  getProtocolColor() {
    const colors: Record<string, string> = {
      DEFICIT: '#10b981', // Emerald 500
      SURPLUS: '#f59e0b', // Amber 500
      MAINTENANCE: '#93918B', // Awakin Stone
      RECOMPOSITION: '#0ea5e9', // Sky 500
    };
    return colors[this.protocolState()];
  }

  // Determina si nos hemos pasado de la meta
  isOverGoal = computed(() => this.consumed() > this.goalB());

  // Calcula la diferencia absoluta o el exceso
  remainingKcal = computed(() => {
    const diff = this.goalB() - this.consumed();
    return diff >= 0 ? diff : Math.abs(diff);
  });

  // Mensaje dinámico para el label superior
  statusLabel = computed(() => {
    if (this.showTotalMode()) return 'Tu progreso';
    if (this.isOverGoal()) return 'Exceso'; // Alerta de sistema
    if (this.consumed() === this.goalB()) return 'Meta alcanzada';
    return 'Te falta';
  });
}
