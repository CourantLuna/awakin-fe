import { Injectable, Pipe, PipeTransform, inject, signal } from '@angular/core';
import { supabaseClient } from './supabase.service';

interface StoredRecipeImage {
  id: string;
  sourceUrl: string;
  blob: Blob;
  cachedAt: number;
}

const DB_NAME = 'awakin_client_recipe_images_v1';
const STORE_NAME = 'images';
const DB_VERSION = 1;

const blobUrlById = new Map<string, string>();
const blobUrlByUrl = new Map<string, string>();
const sourceUrlById = new Map<string, string>();

/**
 * Normaliza una URL de Supabase Storage a su clave base (sin ?width=...)
 * para reutilizar el mismo Blob cacheado en tarjetas, modales, recetarios, menús y collages.
 */
export function normalizeClientRecipeImageKey(url?: string | null): string {
  if (!url) return '';
  const clean = String(url).trim();
  if (!clean) return '';
  if (clean.startsWith('blob:') || clean.startsWith('data:')) return clean;
  const normalizedPath = clean.replace('/storage/v1/render/image/public/', '/storage/v1/object/public/');
  return normalizedPath.split('?')[0];
}

/**
 * Resolución síncrona O(1) desde memoria del ObjectURL (blob:) ya hidratado desde IndexedDB.
 */
export function resolveCachedClientRecipeImage(urlOrId?: string | null, recipeId?: string | null): string | null {
  if (recipeId) {
    const byId = blobUrlById.get(String(recipeId));
    if (byId) return byId;
  }
  if (!urlOrId) return null;
  const key = normalizeClientRecipeImageKey(urlOrId);
  return blobUrlByUrl.get(key) || blobUrlById.get(String(urlOrId)) || null;
}

function buildFetchUrl(rawUrl: string): string {
  const clean = String(rawUrl).trim();
  if (clean.includes('/storage/v1/object/public/')) {
    const transformed = clean.replace('/storage/v1/object/public/', '/storage/v1/render/image/public/');
    const sep = transformed.includes('?') ? '&' : '?';
    return `${transformed}${sep}width=500&quality=75&resize=contain`;
  }
  return clean;
}

@Injectable({ providedIn: 'root' })
export class RecipeImageCacheService {
  private dbPromise: Promise<IDBDatabase | null> | null = null;
  private warmUpPromise: Promise<void> | null = null;
  private hydratedFromDb = false;

  public readonly cacheVersion = signal<number>(0);
  public readonly totalCount = signal<number>(0);
  public readonly cachedCount = signal<number>(0);
  public readonly isSyncing = signal<boolean>(false);

  private openDb(): Promise<IDBDatabase | null> {
    if (typeof indexedDB === 'undefined') return Promise.resolve(null);
    if (this.dbPromise) return this.dbPromise;

    this.dbPromise = new Promise((resolve) => {
      try {
        const req = indexedDB.open(DB_NAME, DB_VERSION);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(STORE_NAME)) {
            db.createObjectStore(STORE_NAME, { keyPath: 'id' });
          }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
    return this.dbPromise;
  }

  private registerInMemory(id: string, sourceUrl: string, blob: Blob): string {
    const prev = blobUrlById.get(id);
    if (prev) {
      try {
        URL.revokeObjectURL(prev);
      } catch {
        // ignore
      }
    }
    const objUrl = URL.createObjectURL(blob);
    const normUrl = normalizeClientRecipeImageKey(sourceUrl);
    blobUrlById.set(id, objUrl);
    sourceUrlById.set(id, normUrl);
    if (normUrl) {
      blobUrlByUrl.set(normUrl, objUrl);
    }
    return objUrl;
  }

  /**
   * Hidrata en memoria todas las portadas ya persistidas en IndexedDB (~15–30ms).
   */
  public async hydrateFromIndexedDb(): Promise<void> {
    if (this.hydratedFromDb) return;
    this.hydratedFromDb = true;

    const db = await this.openDb();
    if (!db) return;

    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const req = tx.objectStore(STORE_NAME).getAll();
        req.onsuccess = () => {
          const rows: StoredRecipeImage[] = Array.isArray(req.result) ? req.result : [];
          for (const row of rows) {
            if (row?.id && row?.blob instanceof Blob && row?.sourceUrl) {
              this.registerInMemory(row.id, row.sourceUrl, row.blob);
            }
          }
          this.cachedCount.set(blobUrlById.size);
          if (rows.length > 0) {
            this.cacheVersion.update((v) => v + 1);
          }
          resolve();
        };
        req.onerror = () => resolve();
      } catch {
        resolve();
      }
    });
  }

  /**
   * Precarga en segundo plano al iniciar sesión todas las portadas de recetas (intake_dishes)
   * que aún no estén en IndexedDB o cuya URL cambió.
   */
  public warmUpAll(): Promise<void> {
    if (this.warmUpPromise) return this.warmUpPromise;

    this.warmUpPromise = (async () => {
      this.isSyncing.set(true);
      try {
        await this.hydrateFromIndexedDb();

        const { data: dishes } = await supabaseClient
          .from('intake_dishes')
          .select('id, cover_image_url')
          .not('cover_image_url', 'is', null);

        const withCovers = (Array.isArray(dishes) ? dishes : []).filter(
          (r: any) => r?.id && typeof r?.cover_image_url === 'string' && r.cover_image_url.trim().length > 0
        );

        this.totalCount.set(withCovers.length);

        const missing = withCovers.filter((r: any) => {
          const id = String(r.id);
          const normUrl = normalizeClientRecipeImageKey(r.cover_image_url);
          return !blobUrlById.has(id) || sourceUrlById.get(id) !== normUrl;
        });

        this.cachedCount.set(withCovers.length - missing.length);
        if (missing.length === 0) return;

        const CONCURRENCY = 6;
        let idx = 0;
        const worker = async () => {
          while (idx < missing.length) {
            const current: any = missing[idx++];
            await this.fetchAndStore(String(current.id), String(current.cover_image_url));
          }
        };

        await Promise.all(Array.from({ length: Math.min(CONCURRENCY, missing.length) }, () => worker()));
      } catch {
        // Silencioso: las vistas mantienen su URL de respaldo
      } finally {
        this.isSyncing.set(false);
        this.warmUpPromise = null;
      }
    })();

    return this.warmUpPromise;
  }

  private async fetchAndStore(id: string, rawUrl: string): Promise<void> {
    const normUrl = normalizeClientRecipeImageKey(rawUrl);
    if (!normUrl) return;

    const tryFetch = async (targetUrl: string): Promise<Blob | null> => {
      try {
        const res = await fetch(targetUrl, { mode: 'cors', cache: 'force-cache' });
        if (!res.ok) return null;
        const blob = await res.blob();
        return blob && blob.size > 0 ? blob : null;
      } catch {
        return null;
      }
    };

    const optUrl = buildFetchUrl(rawUrl);
    let blob = await tryFetch(optUrl);
    if (!blob && optUrl !== rawUrl) {
      blob = await tryFetch(rawUrl);
    }
    if (!blob) return;

    this.registerInMemory(id, rawUrl, blob);
    this.cachedCount.update((c) => c + 1);
    this.cacheVersion.update((v) => v + 1);

    const db = await this.openDb();
    if (!db) return;

    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).put({
          id,
          sourceUrl: normUrl,
          blob,
          cachedAt: Date.now(),
        } as StoredRecipeImage);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      } catch {
        resolve();
      }
    });
  }

  public getUrl(url?: string | null, recipeId?: string | null): string {
    this.cacheVersion();
    const cached = resolveCachedClientRecipeImage(url, recipeId);
    return cached || (url ? String(url).trim() : '');
  }
}

@Pipe({
  name: 'recipeImg',
  standalone: true,
  pure: false,
})
export class RecipeImagePipe implements PipeTransform {
  private readonly cache = inject(RecipeImageCacheService);

  transform(url?: string | null, recipeId?: string | null): string {
    return this.cache.getUrl(url, recipeId);
  }
}
