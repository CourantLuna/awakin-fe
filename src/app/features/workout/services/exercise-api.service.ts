import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, catchError, firstValueFrom, forkJoin, from, map, of, switchMap, tap, throwError } from 'rxjs';
import { environment } from '../../../../environments/environment';
import {
  getAllExercisesOffline,
  getExerciseByIdOffline,
  putExercisesOffline,
  queryExercisesOffline,
} from './exercise-offline-store';
import {
  ExerciseDetail,
  ExerciseSummary,
  PaginatedExercisesResponse,
  BodyMapTaxonomyResponse,
  EquipmentResponse
} from '../models/exercises.models';

@Injectable({
  providedIn: 'root'
})
export class ExerciseApiService {
  private readonly http = inject(HttpClient);

  private readonly apiUrl = environment.exercisesApiUrl || 'https://exercises.awakin.app/api';
  private readonly cdnUrl = environment.exercisesCdnUrl || 'https://exercises.awakin.app';
  private readonly fallbackApiUrl = 'https://exercises.awakin.app/api';
  private readonly fallbackCdnUrl = 'https://exercises.awakin.app';
  private readonly CACHE_KEY = 'awakin_exercise_api_cache_v1';
  private readonly LIB_SYNC_KEY = 'awakin_exercise_lib_synced_at';
  private memoryCache = new Map<string, any>();
  private fullSyncInFlight: Promise<void> | null = null;

  constructor() {
    this.hydrateCache();
  }

  private hydrateCache(): void {
    if (typeof localStorage === 'undefined') return;
    try {
      const raw = localStorage.getItem(this.CACHE_KEY);
      if (!raw) return;
      const entries = JSON.parse(raw) as [string, any][];
      if (Array.isArray(entries)) {
        this.memoryCache = new Map(entries);
      }
    } catch {
      // Ignorar caché corrupta
    }
  }

  private writeCache(key: string, value: any): void {
    this.memoryCache.set(key, value);
    // Limitar tamaño en localStorage (~120 entradas)
    while (this.memoryCache.size > 120) {
      const firstKey = this.memoryCache.keys().next().value;
      if (firstKey !== undefined) this.memoryCache.delete(firstKey);
      else break;
    }
    if (typeof localStorage === 'undefined') return;
    try {
      localStorage.setItem(this.CACHE_KEY, JSON.stringify(Array.from(this.memoryCache.entries())));
    } catch {
      // Si excede cuota, recortar a la mitad y reintentar
      try {
        const entries = Array.from(this.memoryCache.entries()).slice(-50);
        this.memoryCache = new Map(entries);
        localStorage.setItem(this.CACHE_KEY, JSON.stringify(entries));
      } catch {}
    }
  }

  private withOfflineCache<T>(cacheKey: string, req$: Observable<T>, offlineFallback?: () => Promise<T | null>): Observable<T> {
    return req$.pipe(
      tap((res) => this.writeCache(cacheKey, res)),
      catchError((err) => {
        if (this.memoryCache.has(cacheKey)) {
          return of(this.memoryCache.get(cacheKey) as T);
        }
        if (offlineFallback) {
          return from(offlineFallback()).pipe(
            switchMap((fb) => (fb ? of(fb) : throwError(() => err)))
          );
        }
        return throwError(() => err);
      })
    );
  }

  /**
   * Sincroniza en segundo plano toda la biblioteca de ejercicios en IndexedDB
   * y precarga sus miniaturas y GIFs para disponibilidad 100% offline.
   */
  public syncFullLibraryInBackground(force = false): Promise<void> {
    if (typeof window === 'undefined' || (typeof navigator !== 'undefined' && !navigator.onLine)) {
      return Promise.resolve();
    }
    if (this.fullSyncInFlight) return this.fullSyncInFlight;

    this.fullSyncInFlight = (async () => {
      try {
        const lastSync = Number(localStorage.getItem(this.LIB_SYNC_KEY) || 0);
        const sevenDaysMs = 7 * 24 * 60 * 60 * 1000;
        const existing = await getAllExercisesOffline();
        if (!force && existing.length > 50 && Date.now() - lastSync < sevenDaysMs) {
          return;
        }

        await Promise.all([
          firstValueFrom(this.getBodyMapTaxonomy()).catch(() => null),
          firstValueFrom(this.getEquipmentList()).catch(() => null),
        ]);

        const firstPage = await firstValueFrom(this.searchExercises({ page: 1, limit: 100 })).catch(() => null);
        if (!firstPage?.data?.length) return;

        const allCollected: ExerciseSummary[] = [...firstPage.data];
        await putExercisesOffline(firstPage.data);

        const totalPages = Math.max(1, Number(firstPage.pagination?.totalPages || 1));
        const pageBatch = 3;
        for (let p = 2; p <= totalPages; p += pageBatch) {
          if (typeof navigator !== 'undefined' && !navigator.onLine) return;
          const pagesToFetch: number[] = [];
          for (let j = p; j < p + pageBatch && j <= totalPages; j++) pagesToFetch.push(j);
          const results = await Promise.all(
            pagesToFetch.map((pg) =>
              firstValueFrom(this.searchExercises({ page: pg, limit: 100 })).catch(() => null)
            )
          );
          const batchItems = results.flatMap((r) => r?.data || []);
          if (batchItems.length > 0) {
            allCollected.push(...batchItems);
            await putExercisesOffline(batchItems);
          }
        }

        try {
          localStorage.setItem(this.LIB_SYNC_KEY, String(Date.now()));
        } catch {}

        // Precargar imágenes y GIFs en el Service Worker en lotes pequeños
        const mediaUrls = new Set<string>();
        for (const ex of allCollected) {
          if (ex.image) mediaUrls.add(this.getMediaUrl(ex.image));
          if (ex.gif_url) mediaUrls.add(this.getMediaUrl(ex.gif_url));
        }
        const urls = Array.from(mediaUrls).filter((u) => /^https?:\/\//i.test(u));
        const mediaBatchSize = 6;
        for (let i = 0; i < urls.length; i += mediaBatchSize) {
          if (typeof navigator !== 'undefined' && !navigator.onLine) break;
          await Promise.all(
            urls.slice(i, i + mediaBatchSize).map((u) => fetch(u, { mode: 'no-cors' }).catch(() => undefined))
          );
        }
      } finally {
        this.fullSyncInFlight = null;
      }
    })();

    return this.fullSyncInFlight;
  }

  /**
   * Resuelve la URL pública y absoluta de una miniatura o GIF
   * @param relativePath ej: "images/0001-2gPfomN.jpg" o "videos/0001-2gPfomN.gif"
   */
  getMediaUrl(relativePath?: string | null): string {
    if (!relativePath) return '';
    if (relativePath.startsWith('http')) return relativePath;
    let cleanPath = relativePath.startsWith('/') ? relativePath.slice(1) : relativePath;
    const base = this.cdnUrl.endsWith('/') ? this.cdnUrl.slice(0, -1) : this.cdnUrl;

    if (base.endsWith('/public') && cleanPath.startsWith('public/')) {
      cleanPath = cleanPath.slice('public/'.length);
    }
    return `${base}/${cleanPath}`;
  }

  private normalizeSearchText(str: string): string {
    return String(str || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .trim();
  }

  private extractLongTokens(raw?: string | null): string[] {
    if (!raw || !raw.trim()) return [];
    const words = this.normalizeSearchText(raw)
      .split(/[^a-z0-9]+/)
      .filter(Boolean);
    return Array.from(new Set(words.filter((w) => w.length > 3)));
  }

  private withTokenSearchFallback(
    primary$: Observable<PaginatedExercisesResponse>,
    rawSearch: string | null | undefined,
    fetchToken: (token: string) => Observable<PaginatedExercisesResponse>,
    page: number,
    limit: number
  ): Observable<PaginatedExercisesResponse> {
    const tokens = this.extractLongTokens(rawSearch);
    if (tokens.length < 2) return primary$;

    return primary$.pipe(
      switchMap((res) => {
        if ((res?.data?.length || 0) >= limit) return of(res);
        return forkJoin([
          of(res),
          ...tokens.slice(0, 5).map((tok) =>
            fetchToken(tok).pipe(catchError(() => of({ success: false, data: [] } as any)))
          ),
        ]).pipe(
          map((responses) => {
            const byId = new Map<string, { item: ExerciseSummary; score: number }>();
            for (const r of responses) {
              for (const item of (r?.data || []) as ExerciseSummary[]) {
                const nameNorm = this.normalizeSearchText(item.name || '');
                const metaNorm = this.normalizeSearchText(
                  `${item.target || ''} ${item.equipment || ''} ${item.body_part || ''}`
                );
                let score = 0;
                let matched = 0;
                for (const tok of tokens) {
                  if (nameNorm.includes(tok)) {
                    matched++;
                    score += 120;
                  } else if (metaNorm.includes(tok)) {
                    matched++;
                    score += 45;
                  }
                }
                if (matched < tokens.length) continue;
                if (tokens.length > 1) score += 250;
                const prev = byId.get(item.id);
                if (!prev || score > prev.score) {
                  byId.set(item.id, { item, score });
                }
              }
            }
            const ranked = Array.from(byId.values())
              .sort((a, b) => b.score - a.score)
              .map((v) => v.item);
            const total = ranked.length;
            const totalPages = Math.max(1, Math.ceil(total / limit));
            const start = (page - 1) * limit;
            return {
              ...res,
              success: true,
              data: ranked.slice(start, start + limit),
              pagination: {
                page,
                limit,
                total,
                totalPages,
                hasNextPage: page < totalPages,
                hasPrevPage: page > 1,
              },
            };
          })
        );
      })
    );
  }

  /**
   * Obtiene ejercicios a partir del click en un músculo o articulación del BodyMap
   * @param bodyMapId ID emitido por el BodyMapComponent (ej: 'upper-pectoralis', 'quads', 'knees')
   * @param page Página actual (default: 1)
   * @param limit Cantidad por página (default: 24)
   * @param equipment Filtro opcional por equipamiento
   * @param search Filtro opcional por búsqueda de texto
   * @param primaryOnly Si es true, excluye sinergistas y devuelve solo objetivo primario
   */
  getExercisesByBodyMap(
    bodyMapId: string,
    page: number = 1,
    limit: number = 24,
    equipment?: string | null,
    search?: string | null,
    primaryOnly: boolean = false
  ): Observable<PaginatedExercisesResponse> {
    let params = new HttpParams()
      .set('body_map_id', bodyMapId)
      .set('page', page.toString())
      .set('limit', limit.toString())
      .set('lang', 'es'); // Solo instrucciones en español

    if (primaryOnly) {
      params = params.set('primary_only', 'true');
    }

    if (equipment && equipment !== 'all' && equipment !== 'Todos') {
      params = params.set('equipment', equipment);
    }
    if (search && search.trim()) {
      params = params.set('search', search.trim());
    }

    const fetchRaw = (searchTerm?: string | null, customLimit = limit) => {
      let p = new HttpParams()
        .set('body_map_id', bodyMapId)
        .set('page', page.toString())
        .set('limit', customLimit.toString())
        .set('lang', 'es');
      if (primaryOnly) p = p.set('primary_only', 'true');
      if (equipment && equipment !== 'all' && equipment !== 'Todos') p = p.set('equipment', equipment);
      if (searchTerm && searchTerm.trim()) p = p.set('search', searchTerm.trim());
      return this.http.get<PaginatedExercisesResponse>(`${this.apiUrl}/exercises`, { params: p }).pipe(
        tap((res) => { if (res?.data?.length) void putExercisesOffline(res.data); }),
        catchError((err) => {
          if (this.apiUrl !== this.fallbackApiUrl) {
            return this.http.get<PaginatedExercisesResponse>(`${this.fallbackApiUrl}/exercises`, { params: p });
          }
          return throwError(() => err);
        })
      );
    };

    const cacheKey = `bm:${bodyMapId}:${page}:${limit}:${primaryOnly}:${equipment || ''}:${search || ''}`;
    return this.withOfflineCache(
      cacheKey,
      this.withTokenSearchFallback(
        fetchRaw(search, limit),
        search,
        (tok) => fetchRaw(tok, 100),
        page,
        limit
      ),
      () => queryExercisesOffline({ body_map_id: bodyMapId, page, limit, equipment: equipment || undefined, search: search || undefined, primaryOnly })
    );
  }

  /**
   * Búsqueda general con filtros combinados (nombre, equipo, músculo)
   */
  searchExercises(options: {
    search?: string;
    body_part?: string;
    target?: string;
    equipment?: string;
    body_map_id?: string;
    page?: number;
    limit?: number;
  }): Observable<PaginatedExercisesResponse> {
    let params = new HttpParams().set('lang', 'es');

    if (options.search?.trim()) params = params.set('search', options.search.trim());
    if (options.body_map_id) params = params.set('body_map_id', options.body_map_id);
    if (options.body_part) params = params.set('body_part', options.body_part);
    if (options.target) params = params.set('target', options.target);
    if (options.equipment && options.equipment !== 'all' && options.equipment !== 'Todos') {
      params = params.set('equipment', options.equipment);
    }
    if (options.page) params = params.set('page', options.page.toString());
    if (options.limit) params = params.set('limit', options.limit.toString());

    const fetchRaw = (searchTerm?: string, customLimit = options.limit || 24) => {
      let p = new HttpParams().set('lang', 'es');
      if (searchTerm?.trim()) p = p.set('search', searchTerm.trim());
      if (options.body_map_id) p = p.set('body_map_id', options.body_map_id);
      if (options.body_part) p = p.set('body_part', options.body_part);
      if (options.target) p = p.set('target', options.target);
      if (options.equipment && options.equipment !== 'all' && options.equipment !== 'Todos') {
        p = p.set('equipment', options.equipment);
      }
      if (options.page) p = p.set('page', options.page.toString());
      p = p.set('limit', customLimit.toString());

      return this.http.get<PaginatedExercisesResponse>(`${this.apiUrl}/exercises`, { params: p }).pipe(
        tap((res) => { if (res?.data?.length) void putExercisesOffline(res.data); }),
        catchError((err) => {
          if (this.apiUrl !== this.fallbackApiUrl) {
            return this.http.get<PaginatedExercisesResponse>(`${this.fallbackApiUrl}/exercises`, { params: p });
          }
          return throwError(() => err);
        })
      );
    };

    const cacheKey = `search:${JSON.stringify(options)}`;
    return this.withOfflineCache(
      cacheKey,
      this.withTokenSearchFallback(
        fetchRaw(options.search, options.limit || 24),
        options.search,
        (tok) => fetchRaw(tok, 100),
        options.page || 1,
        options.limit || 24
      ),
      () => queryExercisesOffline(options)
    );
  }

  /**
   * Obtiene el detalle completo de un ejercicio (instrucciones paso a paso y multimedia)
   */
  getExerciseDetail(id: string): Observable<{ success: boolean; data: ExerciseDetail }> {
    const params = new HttpParams().set('lang', 'es');
    return this.withOfflineCache(
      `detail:${id}`,
      this.http.get<{ success: boolean; data: ExerciseDetail }>(
        `${this.apiUrl}/exercises/${id}`,
        { params }
      ).pipe(
        tap((res) => { if (res?.data) void putExercisesOffline([res.data]); }),
        catchError((err) => {
          if (this.apiUrl !== this.fallbackApiUrl) {
            return this.http.get<{ success: boolean; data: ExerciseDetail }>(
              `${this.fallbackApiUrl}/exercises/${id}`,
              { params }
            );
          }
          return throwError(() => err);
        })
      ),
      async () => {
        const offline = await getExerciseByIdOffline(id);
        return offline ? { success: true, data: offline } : null;
      }
    );
  }

  /**
   * Obtiene la taxonomía completa del BodyMap con sus 56 regiones y contadores
   */
  getBodyMapTaxonomy(): Observable<BodyMapTaxonomyResponse> {
    return this.withOfflineCache(
      'taxonomy',
      this.http.get<BodyMapTaxonomyResponse>(`${this.apiUrl}/body-map`).pipe(
        catchError((err) => {
          if (this.apiUrl !== this.fallbackApiUrl) {
            return this.http.get<BodyMapTaxonomyResponse>(`${this.fallbackApiUrl}/body-map`);
          }
          return throwError(() => err);
        })
      )
    );
  }

  /**
   * Obtiene la lista de equipamientos disponibles y el recuento de ejercicios
   */
  getEquipmentList(): Observable<EquipmentResponse> {
    return this.withOfflineCache(
      'equipment',
      this.http.get<EquipmentResponse>(`${this.apiUrl}/equipment`).pipe(
        catchError((err) => {
          if (this.apiUrl !== this.fallbackApiUrl) {
            return this.http.get<EquipmentResponse>(`${this.fallbackApiUrl}/equipment`);
          }
          return throwError(() => err);
        })
      )
    );
  }
}

