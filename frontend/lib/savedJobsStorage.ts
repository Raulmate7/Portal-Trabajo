/**
 * Utilidad compartida de almacenamiento en cliente para ofertas guardadas, comparación,
 * historial y limpieza RGPD (CAND-001, CAND-002, CAND-036, CAND-039).
 */

export const SAVED_JOBS_KEY = 'saved_jobs';
export const SAVED_JOBS_CACHE_KEY = 'portal_saved_jobs_cache';
export const COMPARED_JOBS_KEY = 'compared_jobs';
export const PENDING_AUTH_ACTION_KEY = 'portal_pending_auth_action';
export const STREAK_DATA_KEY = 'portal_streak_data';
export const RECENTLY_VIEWED_KEY = 'recently-viewed-jobs';
export const APPLIED_JOBS_KEY = 'applied_job_ids';
export const SUBSCRIBER_TECH_KEY = 'subscriber_tech_keywords';

export type ApplicationStatus = 'saved' | 'applied' | 'interview' | 'offer' | 'rejected';

export interface LocalSavedJob {
  id: string;
  title?: string;
  company?: string;
  location?: string;
  salary?: string | null;
  category?: string | null;
  slug?: string;
  savedAt?: string;
  applicationStatus?: ApplicationStatus;
  personalNote?: string;
}

export interface PendingAuthAction {
  type: 'save_job' | 'reaction';
  jobId: string;
  reactionType?: 'like' | 'dislike';
  createdAt: number;
}

function safeParseJson<T>(raw: string | null): T | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export function readLocalSavedJobs(): LocalSavedJob[] {
  if (typeof window === 'undefined') return [];
  try {
    const parsed = safeParseJson<unknown>(localStorage.getItem(SAVED_JOBS_KEY));
    if (!Array.isArray(parsed)) return [];
    const seen = new Set<string>();
    const out: LocalSavedJob[] = [];
    for (const item of parsed) {
      if (item && typeof item === 'object' && 'id' in item) {
        const idStr = String((item as { id: unknown }).id || '').trim();
        if (!idStr || seen.has(idStr)) continue;
        seen.add(idStr);
        const rec = item as Record<string, unknown>;
        out.push({
          id: idStr,
          title: typeof rec.title === 'string' ? rec.title : undefined,
          company: typeof rec.company === 'string' ? rec.company : undefined,
          location: typeof rec.location === 'string' ? rec.location : undefined,
          salary: typeof rec.salary === 'string' ? rec.salary : null,
          category: typeof rec.category === 'string' ? rec.category : null,
          slug: typeof rec.slug === 'string' ? rec.slug : undefined,
          savedAt: typeof rec.savedAt === 'string' ? rec.savedAt : undefined,
          applicationStatus:
            typeof rec.applicationStatus === 'string' &&
            ['saved', 'applied', 'interview', 'offer', 'rejected'].includes(rec.applicationStatus)
              ? (rec.applicationStatus as ApplicationStatus)
              : undefined,
          personalNote: typeof rec.personalNote === 'string' ? rec.personalNote.slice(0, 500) : undefined,
        });
      } else if (typeof item === 'string' || typeof item === 'number') {
        const idStr = String(item).trim();
        if (idStr && !seen.has(idStr)) {
          seen.add(idStr);
          out.push({ id: idStr });
        }
      }
    }
    return out;
  } catch {
    return [];
  }
}

export function writeLocalSavedJobs(
  jobs: LocalSavedJob[],
  options?: { silent?: boolean }
): void {
  if (typeof window === 'undefined') return;
  try {
    const trimmed = jobs.slice(0, 200);
    localStorage.setItem(SAVED_JOBS_KEY, JSON.stringify(trimmed));
    // Espejo compacto para /offline (CAND-002)
    const cacheItems = trimmed.slice(0, 12).map((j) => ({
      id: j.id,
      title: j.title,
      company: j.company,
      location: j.location,
      slug: j.slug,
    }));
    localStorage.setItem(SAVED_JOBS_CACHE_KEY, JSON.stringify(cacheItems));
    if (!options?.silent) {
      window.dispatchEvent(new Event('saved_jobs_changed'));
    }
  } catch {
    // Storage deshabilitado o cuota llena
  }
}

export function toggleLocalSavedJob(job: LocalSavedJob): { saved: boolean; list: LocalSavedJob[] } {
  const current = readLocalSavedJobs();
  const jobIdStr = String(job.id);
  const exists = current.some((j) => j.id === jobIdStr);
  const nextList = exists
    ? current.filter((j) => j.id !== jobIdStr)
    : [{ ...job, id: jobIdStr, savedAt: job.savedAt || new Date().toISOString() }, ...current];
  writeLocalSavedJobs(nextList);
  return { saved: !exists, list: nextList };
}

export function removeLocalSavedJob(jobId: string | number): LocalSavedJob[] {
  const target = String(jobId);
  const nextList = readLocalSavedJobs().filter((j) => j.id !== target);
  writeLocalSavedJobs(nextList);
  return nextList;
}

export function updateLocalSavedJobMeta(
  jobId: string | number,
  meta: { applicationStatus?: ApplicationStatus; personalNote?: string },
  options?: { silent?: boolean }
): LocalSavedJob[] {
  const target = String(jobId);
  const nextList = readLocalSavedJobs().map((j) =>
    j.id === target
      ? {
          ...j,
          ...(meta.applicationStatus !== undefined ? { applicationStatus: meta.applicationStatus } : {}),
          ...(meta.personalNote !== undefined ? { personalNote: meta.personalNote.slice(0, 500) } : {}),
        }
      : j
  );
  writeLocalSavedJobs(nextList, options);
  return nextList;
}

export function setPendingAuthAction(action: PendingAuthAction): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(PENDING_AUTH_ACTION_KEY, JSON.stringify(action));
  } catch {}
}

export function consumePendingAuthAction(): PendingAuthAction | null {
  if (typeof window === 'undefined') return null;
  try {
    const parsed = safeParseJson<PendingAuthAction>(localStorage.getItem(PENDING_AUTH_ACTION_KEY));
    localStorage.removeItem(PENDING_AUTH_ACTION_KEY);
    if (!parsed || !parsed.jobId) return null;
    if (Date.now() - Number(parsed.createdAt || 0) > 60 * 60 * 1000) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function readComparedJobIds(): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const parsed = safeParseJson<unknown>(localStorage.getItem(COMPARED_JOBS_KEY));
    if (!Array.isArray(parsed)) return [];
    const out: string[] = [];
    const seen = new Set<string>();
    for (const entry of parsed) {
      const id = String(entry || '').trim();
      if (id && !seen.has(id)) {
        seen.add(id);
        out.push(id);
      }
    }
    return out.slice(0, 3);
  } catch {
    return [];
  }
}

export function writeComparedJobIds(ids: string[]): void {
  if (typeof window === 'undefined') return;
  try {
    const normalized = Array.from(new Set(ids.map((id) => String(id).trim()).filter(Boolean))).slice(0, 3);
    localStorage.setItem(COMPARED_JOBS_KEY, JSON.stringify(normalized));
    window.dispatchEvent(new Event('compared_jobs_updated'));
  } catch {}
}

/**
 * Sincroniza ofertas guardadas localmente y pendingAction con la nube tras iniciar sesión.
 * Si knownCloudIds ya contiene todos los IDs locales, evita disparar POST /api/auth/saved-jobs redundantes (M02-047).
 */
export async function syncLocalCandidateActionsToCloud(knownCloudIds?: Set<string>): Promise<string[]> {
  if (typeof window === 'undefined') return [];
  const localSaved = readLocalSavedJobs();
  const pending = consumePendingAuthAction();

  const idsToSync = new Set<string>(localSaved.map((j) => j.id));
  if (pending?.type === 'save_job' && pending.jobId) {
    idsToSync.add(String(pending.jobId));
  }

  const missingCloudIds = knownCloudIds
    ? Array.from(idsToSync).filter((id) => !knownCloudIds.has(id))
    : Array.from(idsToSync);

  // R3-M02-017: Solo devolver IDs confirmados por el servidor (nunca falsear sincronización en fallo de red/4xx/5xx)
  const confirmedIds: string[] = [];
  if (missingCloudIds.length > 0) {
    try {
      const resp = await fetch('/api/auth/saved-jobs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ jobIds: missingCloudIds.slice(0, 200) }),
      });
      if (resp.ok) {
        const data = await resp.json().catch(() => null);
        if (Array.isArray(data?.validJobIds)) {
          for (const id of data.validJobIds) {
            confirmedIds.push(String(id));
          }
        }
      } else if (pending?.type === 'save_job') {
        setPendingAuthAction(pending);
      }
    } catch {
      if (pending?.type === 'save_job') {
        setPendingAuthAction(pending);
      }
    }
  }

  // CAND-019: Sincronizar votos locales react:* hacia job_reactions al iniciar sesión
  try {
    const reactionsToSync: { jobId: string; reactionType: 'like' | 'dislike' }[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith('react:')) {
        const jobId = k.slice('react:'.length).trim();
        const val = localStorage.getItem(k);
        if (jobId && (val === 'like' || val === 'dislike')) {
          reactionsToSync.push({ jobId, reactionType: val });
        }
      }
    }
    if (reactionsToSync.length > 0) {
      await fetch('/api/auth/reactions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reactions: reactionsToSync.slice(0, 100) }),
      });
    }
  } catch {}

  return confirmedIds;
}

/**
 * Purga local completa tras supresión RGPD (CAND-039) o cierre explícito.
 */
export function purgeCandidateBrowserStorage(): void {
  if (typeof window === 'undefined') return;
  try {
    const keysToRemove = [
      SAVED_JOBS_KEY,
      SAVED_JOBS_CACHE_KEY,
      COMPARED_JOBS_KEY,
      PENDING_AUTH_ACTION_KEY,
      STREAK_DATA_KEY,
      'user_streak',
      RECENTLY_VIEWED_KEY,
      APPLIED_JOBS_KEY,
      SUBSCRIBER_TECH_KEY,
    ];
    for (const k of keysToRemove) {
      localStorage.removeItem(k);
    }
    // Eliminar votos locales react:*
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const k = localStorage.key(i);
      if (k && k.startsWith('react:')) {
        localStorage.removeItem(k);
      }
    }
    localStorage.removeItem('candidate_session_token');
    sessionStorage.removeItem('candidate_session_token');
    sessionStorage.removeItem('portal_streak_session_v1');
    sessionStorage.removeItem('portal_b2b_affiliate_ref');
    window.dispatchEvent(new Event('saved_jobs_changed'));
    window.dispatchEvent(new Event('compared_jobs_updated'));
    window.dispatchEvent(new Event('recently_viewed_updated'));
    window.dispatchEvent(new Event('applied_jobs_changed'));
  } catch {}
}

/**
 * Devuelve los IDs de ofertas vistas recientemente desde localStorage.
 */
export function readLocalRecentlyViewedIds(): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const parsed = safeParseJson<unknown>(localStorage.getItem(RECENTLY_VIEWED_KEY));
    if (!Array.isArray(parsed)) return [];
    const ids: string[] = [];
    for (const item of parsed) {
      if (item && typeof item === 'object' && 'id' in item) {
        const idStr = String((item as { id: unknown }).id || '').trim();
        if (idStr && !ids.includes(idStr)) ids.push(idStr);
      }
    }
    return ids;
  } catch {
    return [];
  }
}

/**
 * Devuelve los IDs de ofertas donde el usuario ha iniciado solicitud/redirección.
 */
export function readLocalAppliedJobIds(): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const parsed = safeParseJson<unknown>(localStorage.getItem(APPLIED_JOBS_KEY));
    if (!Array.isArray(parsed)) return [];
    return Array.from(
      new Set(
        parsed
          .map((item) => String(item || '').trim())
          .filter(Boolean)
      )
    ).slice(0, 200);
  } catch {
    return [];
  }
}

/**
 * Marca una oferta como solicitada en localStorage (máx 200) y notifica a la UI.
 */
export function markLocalJobApplied(jobId: string | number | undefined | null): void {
  if (typeof window === 'undefined' || jobId === undefined || jobId === null) return;
  const normalized = String(jobId).trim();
  if (!normalized) return;
  try {
    const current = readLocalAppliedJobIds().filter((id) => id !== normalized);
    current.unshift(normalized);
    localStorage.setItem(APPLIED_JOBS_KEY, JSON.stringify(current.slice(0, 200)));
    window.dispatchEvent(new Event('applied_jobs_changed'));
  } catch {}
}

const SIMILAR_STOPWORDS = new Set([
  'de', 'la', 'el', 'en', 'con', 'para', 'por', 'y', 'o', 'a', 'the', 'and', 'or', 'for', 'with',
  'remote', 'remoto', 'hibrido', 'hybrid', 'presencial', 'senior', 'sr', 'jr', 'junior', 'mid', 'lead',
  'full', 'time', 'part', 'spain', 'espana', 'madrid', 'barcelona', 'valencia', 'teletrabajo',
]);

/**
 * M02-034: Extrae 2-3 palabras clave limpias del título para enlaces "Buscar similares".
 */
export function cleanSimilarRoleKeywords(title: string | null | undefined): string {
  if (!title) return 'desarrollador';
  const cleaned = String(title)
    .replace(/\([^)]*\)/g, ' ')
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/[^\p{L}\p{N}+#.\s-]/gu, ' ')
    .trim();
  const tokens = cleaned
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2 && !SIMILAR_STOPWORDS.has(t.toLowerCase()));
  if (tokens.length === 0) {
    return cleaned.split(/\s+/).filter(Boolean).slice(0, 3).join(' ') || 'desarrollador';
  }
  return tokens.slice(0, 3).join(' ');
}
