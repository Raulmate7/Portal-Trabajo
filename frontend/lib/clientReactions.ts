'use client';

import { fetchJson } from '@/lib/fetchJson';

export type ReactionVote = 'like' | 'dislike' | null;
export type ReactionFetchResult = { ok: boolean; vote: ReactionVote };

const CACHE_TTL_MS = 30_000;
const voteCache = new Map<string, { value: ReactionVote; fetchedAt: number }>();
const inFlightByJob = new Map<string, Promise<ReactionFetchResult>>();

export const REACTION_UPDATED_EVENT = 'portal_reaction_updated';

export interface ReactionUpdateDetail {
  jobId: string;
  userReaction: ReactionVote;
  likes?: number;
  dislikes?: number;
}

function emitReactionUpdate(detail: ReactionUpdateDetail) {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent<ReactionUpdateDetail>(REACTION_UPDATED_EVENT, { detail }));
}

function broadcastReactionChange() {
  try {
    if (typeof window !== 'undefined' && typeof BroadcastChannel !== 'undefined') {
      const ch = new BroadcastChannel('portal_auth_sync');
      ch.postMessage({ type: 'reaction_changed' });
      ch.close();
    }
  } catch {}
}

/**
 * Deduplica llamadas simultáneas a GET /api/auth/reactions?jobIds=<id>
 * (p. ej. las dos instancias de ReactionButton en /job/[id] desktop + móvil).
 * API real: { success: true, reactions: Record<jobId, 'like' | 'dislike'> }.
 */
export async function getSharedUserReaction(
  jobId: string,
  forceRefresh = false
): Promise<ReactionFetchResult> {
  const key = String(jobId);
  const now = Date.now();
  const cached = voteCache.get(key);
  if (!forceRefresh && cached && now - cached.fetchedAt < CACHE_TTL_MS) {
    return { ok: true, vote: cached.value };
  }

  let promise = inFlightByJob.get(key);
  if (forceRefresh || !promise) {
    promise = (async (): Promise<ReactionFetchResult> => {
      try {
        const res = await fetchJson<{ success?: boolean; reactions?: Record<string, string> }>(
          `/api/auth/reactions?jobIds=${encodeURIComponent(key)}`,
          { cache: 'no-store' }
        );
        if (!res.ok) {
          return { ok: false, vote: null };
        }
        const raw = res.data?.reactions?.[key];
        const vote: ReactionVote = raw === 'like' || raw === 'dislike' ? raw : null;
        voteCache.set(key, { value: vote, fetchedAt: Date.now() });
        return { ok: true, vote };
      } catch {
        return { ok: false, vote: null };
      } finally {
        inFlightByJob.delete(key);
      }
    })();
    inFlightByJob.set(key, promise);
  }

  return promise;
}

export function setSharedReaction(detail: ReactionUpdateDetail): void {
  const key = String(detail.jobId);
  voteCache.set(key, { value: detail.userReaction, fetchedAt: Date.now() });
  emitReactionUpdate(detail);
  broadcastReactionChange();
}

export function resetSharedReactionsCache(): void {
  voteCache.clear();
  inFlightByJob.clear();
}
