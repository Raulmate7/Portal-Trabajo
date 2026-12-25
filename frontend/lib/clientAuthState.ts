'use client';

import { syncLocalCandidateActionsToCloud } from '@/lib/savedJobsStorage';
import { fetchJson } from '@/lib/fetchJson';
import { invalidateSharedSavedJobs } from '@/lib/clientSavedJobs';
import { resetSharedReactionsCache } from '@/lib/clientReactions';

export interface SharedAuthUser {
  uuid: string;
  email: string;
  fullName: string | null;
  role: 'candidate' | 'company' | 'recruiter';
  emailVerified: boolean;
  emailNotificationsEnabled: boolean;
  emailConsentUpdatedAt?: string | null;
  isPremium?: boolean;
  hasBillingPortal?: boolean;
}

export interface SharedAuthState {
  authenticated: boolean;
  showAdminShortcut: boolean;
  user: SharedAuthUser | null;
  savedJobIds: Set<string>;
  preferences?: Record<string, any> | null;
  rateLimited?: boolean;
  transientError?: boolean;
  error?: string | null;
}

let inFlightPromise: Promise<SharedAuthState> | null = null;
let cachedState: SharedAuthState | null = null;
let syncedForUserUuid: string | null = null;

const AUTH_CHANNEL_NAME = 'portal_auth_sync';
let authChannel: BroadcastChannel | null = null;

function getAuthBroadcastChannel(): BroadcastChannel | null {
  if (typeof window === 'undefined' || typeof BroadcastChannel === 'undefined') return null;
  if (!authChannel) {
    try {
      authChannel = new BroadcastChannel(AUTH_CHANNEL_NAME);
      authChannel.addEventListener('message', (event: MessageEvent<{ type?: string }>) => {
        const msgType = event?.data?.type;
        inFlightPromise = null;
        cachedState = null;
        if (msgType === 'auth_changed') {
          syncedForUserUuid = null;
          invalidateSharedSavedJobs();
          resetSharedReactionsCache();
          window.dispatchEvent(new Event('auth_state_changed'));
        } else if (msgType === 'saved_changed') {
          invalidateSharedSavedJobs();
          window.dispatchEvent(new Event('saved_jobs_changed'));
        } else if (msgType === 'reaction_changed') {
          resetSharedReactionsCache();
          window.dispatchEvent(new Event('portal_reactions_updated'));
        }
      });
    } catch {
      return null;
    }
  }
  return authChannel;
}

if (typeof window !== 'undefined') {
  getAuthBroadcastChannel();
}

export function broadcastAuthSync(type: 'auth_changed' | 'saved_changed' | 'reaction_changed'): void {
  try {
    const ch = getAuthBroadcastChannel();
    ch?.postMessage({ type });
  } catch {}
}

export { purgeCandidateBrowserStorage } from '@/lib/savedJobsStorage';

export function resetSharedAuthState(options?: { broadcast?: boolean; dispatchLocal?: boolean }): void {
  inFlightPromise = null;
  cachedState = null;
  syncedForUserUuid = null;
  invalidateSharedSavedJobs();
  resetSharedReactionsCache();
  if (options?.broadcast !== false) {
    broadcastAuthSync('auth_changed');
  }
  if (options?.dispatchLocal && typeof window !== 'undefined') {
    window.dispatchEvent(new Event('auth_state_changed'));
  }
}

export async function getSharedAuthState(forceRefresh = false): Promise<SharedAuthState> {
  if (!forceRefresh && cachedState) {
    return cachedState;
  }
  if (!forceRefresh && inFlightPromise) {
    return inFlightPromise;
  }

  inFlightPromise = (async () => {
    try {
      const res = await fetchJson<any>('/api/auth/me', { cache: 'no-store' });

      // Ante 429 o error transitorio (5xx/red/HTML), NO cachear como sesión cerrada ni sobrescribir el estado previo.
      if (!res.ok) {
        if (cachedState) {
          return {
            ...cachedState,
            rateLimited: res.rateLimited,
            transientError: true,
            error: res.error,
          };
        }
        return {
          authenticated: false,
          showAdminShortcut: false,
          user: null,
          savedJobIds: new Set<string>(),
          preferences: null,
          rateLimited: res.rateLimited,
          transientError: true,
          error: res.error,
        };
      }

      const data = res.data || {};
      if (data?.authenticated && data?.user) {
        const savedSet = new Set<string>(
          Array.isArray(data.savedJobIds) ? data.savedJobIds.map((id: unknown) => String(id)) : []
        );
        const state: SharedAuthState = {
          authenticated: true,
          showAdminShortcut: Boolean(data.showAdminShortcut),
          user: data.user as SharedAuthUser,
          savedJobIds: savedSet,
          preferences: data.preferences || null,
        };
        cachedState = state;

        // Sincronizar favoritos locales en background una única vez por sesión autenticada (CAND-001/CAND-002, R3-M02-017)
        const userUuid = String(data.user.uuid || data.user.email || '');
        if (userUuid && syncedForUserUuid !== userUuid) {
          syncedForUserUuid = userUuid;
          syncLocalCandidateActionsToCloud(savedSet)
            .then((syncedIds) => {
              if (Array.isArray(syncedIds) && syncedIds.length > 0 && cachedState?.authenticated) {
                for (const id of syncedIds) {
                  cachedState.savedJobIds.add(id);
                }
                invalidateSharedSavedJobs();
                window.dispatchEvent(new Event('saved_jobs_changed'));
              }
            })
            .catch(() => {});
        }
        return state;
      }

      const unauthState: SharedAuthState = {
        authenticated: false,
        showAdminShortcut: Boolean(data?.showAdminShortcut),
        user: null,
        savedJobIds: new Set<string>(),
        preferences: null,
      };
      cachedState = unauthState;
      syncedForUserUuid = null;
      return unauthState;
    } catch {
      const fallback: SharedAuthState = {
        authenticated: false,
        showAdminShortcut: false,
        user: null,
        savedJobIds: new Set<string>(),
        preferences: null,
      };
      return fallback;
    } finally {
      inFlightPromise = null;
    }
  })();

  return inFlightPromise;
}

export function mutateCachedSavedJobId(jobId: string, saved: boolean): void {
  if (!cachedState || !cachedState.authenticated) return;
  if (saved) {
    cachedState.savedJobIds.add(jobId);
  } else {
    cachedState.savedJobIds.delete(jobId);
  }
  invalidateSharedSavedJobs();
  broadcastAuthSync('saved_changed');
}
