'use client';

import { syncLocalCandidateActionsToCloud } from '@/lib/savedJobsStorage';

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
}

let inFlightPromise: Promise<SharedAuthState> | null = null;
let cachedState: SharedAuthState | null = null;
let syncedForUserUuid: string | null = null;

export function resetSharedAuthState(): void {
  inFlightPromise = null;
  cachedState = null;
  syncedForUserUuid = null;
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
      const res = await fetch('/api/auth/me', { cache: 'no-store' });
      const data = await res.json().catch(() => ({}));
      if (data?.authenticated && data?.user) {
        const savedSet = new Set<string>(
          Array.isArray(data.savedJobIds) ? data.savedJobIds.map((id: unknown) => String(id)) : []
        );
        const state: SharedAuthState = {
          authenticated: true,
          showAdminShortcut: Boolean(data.showAdminShortcut),
          user: data.user as SharedAuthUser,
          savedJobIds: savedSet,
        };
        cachedState = state;

        // Sincronizar favoritos locales en background una única vez por sesión autenticada (CAND-001/CAND-002)
        const userUuid = String(data.user.uuid || data.user.email || '');
        if (userUuid && syncedForUserUuid !== userUuid) {
          syncedForUserUuid = userUuid;
          syncLocalCandidateActionsToCloud()
            .then((syncedIds) => {
              if (syncedIds.length > 0 && cachedState?.authenticated) {
                for (const id of syncedIds) {
                  cachedState.savedJobIds.add(id);
                }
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
}
