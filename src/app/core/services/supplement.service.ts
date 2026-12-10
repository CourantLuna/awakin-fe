import { Injectable, computed, signal } from '@angular/core';
import { supabaseClient } from './supabase.service';
import {
  SUPPLEMENT_TIMING_LABELS,
  SUPPLEMENT_TIMING_ORDER,
} from '../helpers/supplement-guide-pdf.helper';

export interface ResolvedSupplementItem {
  supplement_id: string;
  name: string;
  category: string;
  format: string;
  dose: string;
  timing: string;
  frequency: string;
  priority: string;
  coach_notes: string | null;
  description: string | null;
  precautions: string | null;
  image_url: string | null;
  recommended_url: string | null;
  sort_order: number;
}

export interface ActiveSupplementGuide {
  assignment_id: string;
  guide_id: string;
  name: string;
  description: string | null;
  goal_tag: string | null;
  notes: string | null;
  start_date: string | null;
  end_date: string | null;
  items: ResolvedSupplementItem[];
}

export interface SupplementDailyLog {
  id: string;
  athlete_id: string;
  supplement_id: string;
  guide_id: string | null;
  log_date: string;
  timing: string | null;
  dose: string | null;
  is_active: boolean;
  taken_at: string;
  updated_at: string;
}

export interface SupplementTimingGroup {
  timing: string;
  label: string;
  items: ResolvedSupplementItem[];
}

@Injectable({ providedIn: 'root' })
export class SupplementService {
  public readonly activeGuide = signal<ActiveSupplementGuide | null>(null);
  public readonly dailyLogs = signal<Map<string, SupplementDailyLog>>(new Map());
  public readonly loading = signal(false);
  public readonly togglingIds = signal<Set<string>>(new Set());

  public readonly hasActiveGuide = computed(() => {
    const g = this.activeGuide();
    return Boolean(g && g.items.length > 0);
  });

  public readonly groupedItems = computed<SupplementTimingGroup[]>(() => {
    const guide = this.activeGuide();
    if (!guide || !guide.items.length) return [];

    const map = new Map<string, ResolvedSupplementItem[]>();
    for (const item of guide.items) {
      const key = item.timing || 'CUALQUIER_HORA';
      if (!map.has(key)) map.set(key, []);
      map.get(key)!.push(item);
    }

    const orderedKeys = [
      ...SUPPLEMENT_TIMING_ORDER.filter((t) => map.has(t)),
      ...Array.from(map.keys()).filter((t) => !(SUPPLEMENT_TIMING_ORDER as readonly string[]).includes(t)),
    ];

    return orderedKeys.map((timing) => ({
      timing,
      label: SUPPLEMENT_TIMING_LABELS[timing] || timing,
      items: map.get(timing) || [],
    }));
  });

  public readonly takenCount = computed(() => {
    const guide = this.activeGuide();
    if (!guide) return 0;
    const logs = this.dailyLogs();
    return guide.items.filter((it) => logs.get(it.supplement_id)?.is_active === true).length;
  });

  public readonly totalCount = computed(() => this.activeGuide()?.items.length ?? 0);

  private static readonly MEAL_TIMINGS_MAP: Record<string, Set<string>> = {
    BREAKFAST: new Set(['DESAYUNO', 'CON_COMIDAS', 'CUALQUIER_HORA']),
    LUNCH: new Set(['ALMUERZO']),
    DINNER: new Set(['CENA', 'ANTES_DE_DORMIR']),
  };

  private static readonly ASSIGNED_TO_MEAL_OR_FASTING = new Set([
    'AYUNAS',
    'DESAYUNO',
    'CON_COMIDAS',
    'CUALQUIER_HORA',
    'ALMUERZO',
    'CENA',
    'ANTES_DE_DORMIR',
  ]);

  public readonly fastingSupplements = computed<ResolvedSupplementItem[]>(() => {
    const items = this.activeGuide()?.items || [];
    return items.filter((it) => it.timing === 'AYUNAS');
  });

  public readonly otherSupplements = computed<ResolvedSupplementItem[]>(() => {
    const items = this.activeGuide()?.items || [];
    return items.filter((it) => !SupplementService.ASSIGNED_TO_MEAL_OR_FASTING.has(it.timing));
  });

  public getSupplementsForMeal(mealType: string): ResolvedSupplementItem[] {
    const set = SupplementService.MEAL_TIMINGS_MAP[mealType];
    if (!set) return [];
    const items = this.activeGuide()?.items || [];
    return items.filter((it) => set.has(it.timing));
  }

  public getTimingLabel(timing: string): string {
    return SUPPLEMENT_TIMING_LABELS[timing] || timing;
  }

  public isTaken(supplementId: string): boolean {
    return this.dailyLogs().get(supplementId)?.is_active === true;
  }

  public getTakenTimeLabel(supplementId: string): string | null {
    const log = this.dailyLogs().get(supplementId);
    if (!log || !log.is_active || !log.taken_at) return null;
    try {
      const d = new Date(log.taken_at);
      return d.toLocaleTimeString('es', { hour: '2-digit', minute: '2-digit' });
    } catch {
      return null;
    }
  }

  public isToggling(supplementId: string): boolean {
    return this.togglingIds().has(supplementId);
  }

  /**
   * Carga la guía activa asignada al atleta (si tiene alguna) resolviendo los suplementos desde `custom_items` (JSONB).
   */
  public async loadActiveGuide(athleteId: string): Promise<void> {
    if (!athleteId) {
      this.activeGuide.set(null);
      return;
    }

    this.loading.set(true);
    try {
      const { data: assignment, error } = await supabaseClient
        .from('supplement_guide_athletes')
        .select(
          `
          id, guide_id, start_date, end_date, general_notes, custom_items,
          guide:supplement_guides(id, name, description, goal_tag, notes, is_active)
        `
        )
        .eq('athlete_id', athleteId)
        .eq('is_active', true)
        .order('updated_at', { ascending: false })
        .limit(1)
        .maybeSingle();

      if (error || !assignment) {
        this.activeGuide.set(null);
        return;
      }

      const guideMeta: any = Array.isArray(assignment.guide) ? assignment.guide[0] : assignment.guide;
      if (guideMeta && guideMeta.is_active === false) {
        this.activeGuide.set(null);
        return;
      }

      const rawItems: any[] = Array.isArray(assignment.custom_items) ? assignment.custom_items : [];
      const supplementIds = Array.from(
        new Set(rawItems.map((it) => String(it.supplement_id || '')).filter(Boolean))
      );

      if (supplementIds.length === 0) {
        this.activeGuide.set(null);
        return;
      }

      const { data: supRows } = await supabaseClient
        .from('supplements')
        .select('*')
        .in('id', supplementIds);

      const supMap = new Map<string, any>();
      for (const s of supRows || []) {
        supMap.set(String(s.id), s);
      }

      const resolved: ResolvedSupplementItem[] = rawItems
        .map((it, idx) => {
          const sup = supMap.get(String(it.supplement_id));
          if (!sup) return null;
          return {
            supplement_id: String(sup.id),
            name: sup.name,
            category: sup.category || 'SALUD',
            format: sup.format || 'CAPSULAS',
            dose: it.dose || sup.default_dose || '1 porción',
            timing: it.timing || sup.default_timing || 'CUALQUIER_HORA',
            frequency: it.frequency || 'DIARIO',
            priority: it.priority || 'ESENCIAL',
            coach_notes: it.coach_notes || null,
            description: sup.description || null,
            precautions: sup.precautions || null,
            image_url: sup.image_url || null,
            recommended_url: sup.recommended_url || null,
            sort_order: Number(it.sort_order ?? idx + 1),
          } as ResolvedSupplementItem;
        })
        .filter((x): x is ResolvedSupplementItem => x !== null)
        .sort((a, b) => a.sort_order - b.sort_order);

      this.activeGuide.set({
        assignment_id: assignment.id,
        guide_id: assignment.guide_id,
        name: guideMeta?.name || 'Guía de Suplementación',
        description: guideMeta?.description || null,
        goal_tag: guideMeta?.goal_tag || null,
        notes: assignment.general_notes || guideMeta?.notes || null,
        start_date: assignment.start_date || null,
        end_date: assignment.end_date || null,
        items: resolved,
      });
    } catch (err) {
      console.warn('[SupplementService] Error cargando guía:', err);
      this.activeGuide.set(null);
    } finally {
      this.loading.set(false);
    }
  }

  /**
   * Carga el estado del checklist diario para la fecha dada (YYYY-MM-DD).
   */
  public async loadDailyLogs(athleteId: string, logDate: string): Promise<void> {
    if (!athleteId || !logDate) {
      this.dailyLogs.set(new Map());
      return;
    }

    try {
      const { data, error } = await supabaseClient
        .from('supplement_daily_logs')
        .select('*')
        .eq('athlete_id', athleteId)
        .eq('log_date', logDate);

      if (error) return;

      const map = new Map<string, SupplementDailyLog>();
      for (const row of (data || []) as SupplementDailyLog[]) {
        map.set(String(row.supplement_id), row);
      }
      this.dailyLogs.set(map);
    } catch (err) {
      console.warn('[SupplementService] Error cargando logs diarios:', err);
    }
  }

  /**
   * Soft-toggle diario estricto:
   * - Si no existe registro para (athlete_id, supplement_id, log_date) -> INSERT con is_active = true, taken_at = NOW()
   * - Si existe y is_active = true -> UPDATE is_active = false (NUNCA se elimina el registro)
   * - Si existe y is_active = false -> UPDATE is_active = true y actualiza taken_at = NOW()
   */
  public async toggleSupplementTaken(
    athleteId: string,
    item: ResolvedSupplementItem,
    logDate: string
  ): Promise<void> {
    if (!athleteId || !item?.supplement_id || !logDate) return;
    if (this.togglingIds().has(item.supplement_id)) return;

    this.togglingIds.update((set) => {
      const next = new Set(set);
      next.add(item.supplement_id);
      return next;
    });

    const nowIso = new Date().toISOString();
    const existing = this.dailyLogs().get(item.supplement_id);
    const guideId = this.activeGuide()?.guide_id || null;

    try {
      if (!existing) {
        const { data, error } = await supabaseClient
          .from('supplement_daily_logs')
          .insert({
            athlete_id: athleteId,
            supplement_id: item.supplement_id,
            guide_id: guideId,
            log_date: logDate,
            timing: item.timing,
            dose: item.dose,
            is_active: true,
            taken_at: nowIso,
            updated_at: nowIso,
          })
          .select('*')
          .single();

        if (!error && data) {
          this.dailyLogs.update((map) => {
            const next = new Map(map);
            next.set(item.supplement_id, data as SupplementDailyLog);
            return next;
          });
        }
      } else if (existing.is_active) {
        // Desactivar SIN eliminar el registro
        const { data, error } = await supabaseClient
          .from('supplement_daily_logs')
          .update({
            is_active: false,
            updated_at: nowIso,
          })
          .eq('id', existing.id)
          .select('*')
          .single();

        if (!error && data) {
          this.dailyLogs.update((map) => {
            const next = new Map(map);
            next.set(item.supplement_id, data as SupplementDailyLog);
            return next;
          });
        }
      } else {
        // Reactivar actualizando taken_at con la nueva fecha/hora
        const { data, error } = await supabaseClient
          .from('supplement_daily_logs')
          .update({
            is_active: true,
            taken_at: nowIso,
            timing: item.timing,
            dose: item.dose,
            updated_at: nowIso,
          })
          .eq('id', existing.id)
          .select('*')
          .single();

        if (!error && data) {
          this.dailyLogs.update((map) => {
            const next = new Map(map);
            next.set(item.supplement_id, data as SupplementDailyLog);
            return next;
          });
        }
      }
    } catch (err) {
      console.warn('[SupplementService] Error en toggle:', err);
    } finally {
      this.togglingIds.update((set) => {
        const next = new Set(set);
        next.delete(item.supplement_id);
        return next;
      });
    }
  }
}
