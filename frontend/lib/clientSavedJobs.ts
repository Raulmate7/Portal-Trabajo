'use client';

import { fetchJson, type FetchJsonResult } from '@/lib/fetchJson';

export interface SavedJobsApiPayload {
  jobs?: any[];
  items?: any[];
  savedJobs?: any[];
  [key: string]: any;
}

const CACHE_TTL_MS = 15_000;
let inFlightPromise: Promise<FetchJsonResult<SavedJobsApiPayload>> | null = null;
let cachedResult: FetchJsonResult<SavedJobsApiPayload> | null = null;
let cachedAt = 0;

/**
 * Obtiene /api/auth/saved-jobs deduplicando peticiones en vuelo y con una caché corta
 * para evitar disparos duplicados al montar /ofertas-guardadas o /mi-perfil.
 */
export async function getSharedSavedJobs(
  forceRefresh = false
): Promise<FetchJsonResult<SavedJobsApiPayload>> {
  const now = Date.now();
  if (!forceRefresh && cachedResult?.ok && now - cachedAt < CACHE_TTL_MS) {
    return cachedResult;
  }
  if (!forceRefresh && inFlightPromise) {
    return inFlightPromise;
  }

  inFlightPromise = (async () => {
    try {
      const result = await fetchJson<SavedJobsApiPayload>('/api/auth/saved-jobs', {
        cache: 'no-store',
      });
      if (result.ok) {
        cachedResult = result;
        cachedAt = Date.now();
      }
      return result;
    } finally {
      inFlightPromise = null;
    }
  })();

  return inFlightPromise;
}

export function invalidateSharedSavedJobs(): void {
  cachedResult = null;
  cachedAt = 0;
  inFlightPromise = null;
}
