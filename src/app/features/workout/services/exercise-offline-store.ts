import { ExerciseDetail, ExerciseSummary, PaginatedExercisesResponse } from '../models/exercises.models';

const DB_NAME = 'awakin_exercise_library_db';
const DB_VERSION = 1;
const STORE_NAME = 'exercises';

let dbPromise: Promise<IDBDatabase | null> | null = null;

function openDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve) => {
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
  return dbPromise;
}

export async function putExercisesOffline(items: (ExerciseSummary | ExerciseDetail)[]): Promise<void> {
  if (!items || items.length === 0) return;
  const db = await openDb();
  if (!db) return;

  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      for (const item of items) {
        if (item?.id) store.put(item);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function getAllExercisesOffline(): Promise<ExerciseDetail[]> {
  const db = await openDb();
  if (!db) return [];

  return new Promise<ExerciseDetail[]>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).getAll();
      req.onsuccess = () => resolve((req.result as ExerciseDetail[]) || []);
      req.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
}

export async function getExerciseByIdOffline(id: string): Promise<ExerciseDetail | null> {
  const db = await openDb();
  if (!db) return null;

  return new Promise<ExerciseDetail | null>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(id);
      req.onsuccess = () => resolve((req.result as ExerciseDetail) || null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

const BODY_MAP_TOKENS: Record<string, string[]> = {
  chest: ['chest', 'pectoral', 'pecho'],
  'upper-pectoralis': ['pectoral', 'chest', 'pecho'],
  'mid-lower-pectoralis': ['pectoral', 'chest', 'pecho'],
  'front-shoulders': ['delt', 'shoulder', 'hombro'],
  'rear-shoulders': ['delt', 'shoulder', 'hombro'],
  'anterior-deltoid': ['delt', 'shoulder', 'hombro'],
  'lateral-deltoid': ['delt', 'shoulder', 'hombro'],
  'posterior-deltoid': ['delt', 'shoulder', 'hombro'],
  biceps: ['bicep', 'bícep', 'upper arms'],
  'long-head-bicep': ['bicep', 'bícep'],
  'short-head-bicep': ['bicep', 'bícep'],
  triceps: ['tricep', 'trícep', 'upper arms'],
  'long-head-triceps': ['tricep', 'trícep'],
  'lateral-head-triceps': ['tricep', 'trícep'],
  'medial-head-triceps': ['tricep', 'trícep'],
  forearms: ['forearm', 'antebrazo', 'lower arms'],
  lats: ['lat', 'dorsal', 'back', 'espalda'],
  traps: ['trap', 'back', 'espalda'],
  'traps-middle': ['trap', 'back', 'espalda'],
  lowerback: ['lower back', 'spine', 'lumbar', 'back'],
  abdominals: ['abs', 'abdom', 'waist', 'core'],
  obliques: ['obliq', 'waist', 'abs', 'core'],
  glutes: ['glute', 'glúteo', 'hip'],
  'gluteus-maximus': ['glute', 'glúteo'],
  'gluteus-medius': ['glute', 'glúteo'],
  quads: ['quad', 'cuádricep', 'upper legs', 'thigh'],
  'outer-quadricep': ['quad', 'cuádricep', 'upper legs'],
  'inner-quadricep': ['quad', 'cuádricep', 'adductor', 'upper legs'],
  'rectus-femoris': ['quad', 'cuádricep', 'upper legs'],
  hamstrings: ['hamstring', 'isquio', 'femoral', 'upper legs'],
  calves: ['calv', 'calf', 'gemelo', 'pantorrilla', 'lower legs'],
  gastrocnemius: ['calv', 'calf', 'lower legs'],
  soleus: ['calv', 'calf', 'lower legs'],
};

export async function queryExercisesOffline(options: {
  search?: string;
  body_part?: string;
  target?: string;
  equipment?: string;
  body_map_id?: string;
  primaryOnly?: boolean;
  page?: number;
  limit?: number;
}): Promise<PaginatedExercisesResponse> {
  const all = await getAllExercisesOffline();
  const q = String(options.search || '').trim().toLowerCase();
  const eq = String(options.equipment || '').trim().toLowerCase();
  const bp = String(options.body_part || '').trim().toLowerCase();
  const tgt = String(options.target || '').trim().toLowerCase();
  const bm = String(options.body_map_id || '').trim().toLowerCase();
  const bmTokens = bm ? BODY_MAP_TOKENS[bm] || [bm.replace(/-/g, ' ')] : [];

  const normalizeText = (s: string) =>
    String(s || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .trim();

  const qNorm = normalizeText(options.search || '');
  const qWords = qNorm.split(/[^a-z0-9]+/).filter(Boolean);
  const longTokens = Array.from(new Set(qWords.filter((w) => w.length > 4)));
  const qTokens = longTokens.length > 0 ? longTokens : Array.from(new Set(qWords));

  const scored: Array<{ ex: ExerciseDetail; score: number }> = [];
  for (const ex of all) {
    if (eq && eq !== 'all' && eq !== 'todos' && String(ex.equipment || '').toLowerCase() !== eq) {
      continue;
    }
    if (bp && String(ex.body_part || '').toLowerCase() !== bp) {
      continue;
    }
    if (tgt && String(ex.target || '').toLowerCase() !== tgt) {
      continue;
    }
    if (bmTokens.length > 0) {
      const primaryBlob = `${ex.target || ''} ${ex.muscle_group || ''} ${ex.body_part || ''}`.toLowerCase();
      const secBlob = (ex.secondary_muscles || []).join(' ').toLowerCase();
      const matchesPrimary = bmTokens.some((t) => primaryBlob.includes(t));
      const matchesSecondary = !options.primaryOnly && bmTokens.some((t) => secBlob.includes(t));
      if (!matchesPrimary && !matchesSecondary) continue;
    }

    let score = 0;
    if (qTokens.length > 0) {
      const nameNorm = normalizeText(ex.name || '');
      const metaNorm = normalizeText(`${ex.target || ''} ${ex.equipment || ''} ${ex.body_part || ''} ${ex.instruction || ''}`);
      let matched = 0;
      if (qNorm && nameNorm.includes(qNorm)) score += 1000;
      else if (qNorm && metaNorm.includes(qNorm)) score += 500;
      for (const tok of qTokens) {
        if (nameNorm.includes(tok)) {
          matched++;
          score += 120;
        } else if (metaNorm.includes(tok)) {
          matched++;
          score += 45;
        }
      }
      if (matched < qTokens.length) continue;
      if (qTokens.length > 1) score += 250;
    }
    scored.push({ ex, score });
  }

  if (qTokens.length > 0) {
    scored.sort((a, b) => b.score - a.score);
  }
  const filtered = scored.map((s) => s.ex);

  const page = Math.max(1, Number(options.page || 1));
  const limit = Math.max(1, Number(options.limit || 24));
  const total = filtered.length;
  const totalPages = Math.max(1, Math.ceil(total / limit));
  const start = (page - 1) * limit;
  const data = filtered.slice(start, start + limit);

  return {
    success: true,
    pagination: {
      page,
      limit,
      total,
      totalPages,
      hasNextPage: page < totalPages,
      hasPrevPage: page > 1,
    },
    filters: {
      body_map_id: options.body_map_id || null,
      search: options.search || null,
      body_part: options.body_part || null,
      target: options.target || null,
      equipment: options.equipment || null,
    },
    data,
  };
}

// --- Almacén IndexedDB para fotos de entrenamientos terminados offline ---
const PHOTO_DB_NAME = 'awakin_pending_workout_photos_db';
const PHOTO_STORE = 'photos';
let photoDbPromise: Promise<IDBDatabase | null> | null = null;

function openPhotoDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  if (photoDbPromise) return photoDbPromise;

  photoDbPromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open(PHOTO_DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(PHOTO_STORE)) {
          db.createObjectStore(PHOTO_STORE, { keyPath: 'tempId' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return photoDbPromise;
}

export async function putPendingWorkoutPhoto(tempId: string, file: File): Promise<void> {
  if (!tempId || !file) return;
  const db = await openPhotoDb();
  if (!db) return;

  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(PHOTO_STORE, 'readwrite');
      tx.objectStore(PHOTO_STORE).put({
        tempId,
        blob: file,
        name: file.name || `workout_${Date.now()}.jpg`,
        type: file.type || 'image/jpeg',
      });
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function getPendingWorkoutPhoto(tempId: string): Promise<File | null> {
  if (!tempId) return null;
  const db = await openPhotoDb();
  if (!db) return null;

  return new Promise<File | null>((resolve) => {
    try {
      const tx = db.transaction(PHOTO_STORE, 'readonly');
      const req = tx.objectStore(PHOTO_STORE).get(tempId);
      req.onsuccess = () => {
        const rec = req.result as { blob?: Blob; name?: string; type?: string } | undefined;
        if (!rec?.blob) {
          resolve(null);
          return;
        }
        if (rec.blob instanceof File) {
          resolve(rec.blob);
          return;
        }
        resolve(new File([rec.blob], rec.name || 'workout.jpg', { type: rec.type || 'image/jpeg' }));
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function deletePendingWorkoutPhoto(tempId: string): Promise<void> {
  if (!tempId) return;
  const db = await openPhotoDb();
  if (!db) return;

  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(PHOTO_STORE, 'readwrite');
      tx.objectStore(PHOTO_STORE).delete(tempId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}
