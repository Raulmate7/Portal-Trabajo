'use client';

import { useState, useEffect } from 'react';
import { reactToJob } from '@/app/actions';
import { getSharedAuthState } from '@/lib/clientAuthState';
import {
  getSharedUserReaction,
  REACTION_UPDATED_EVENT,
  setSharedReaction,
  type ReactionUpdateDetail,
} from '@/lib/clientReactions';

interface Props {
  jobId: string;
  initialLikes: number;
  initialDislikes: number;
}

export default function ReactionButton({ jobId, initialLikes, initialDislikes }: Props) {
  const [likes, setLikes] = useState(initialLikes);
  const [dislikes, setDislikes] = useState(initialDislikes);
  const [userReaction, setUserReaction] = useState<'like' | 'dislike' | null>(null);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    let active = true;
    const key = String(jobId);

    const readSaved = () => {
      try {
        const saved = localStorage.getItem(`react:${key}`);
        setUserReaction(saved === 'like' || saved === 'dislike' ? saved : null);
      } catch {
        setUserReaction(null);
      }
    };

    const reconcileCloudReaction = async (forceRefresh = false) => {
      try {
        const authState = await getSharedAuthState();
        if (!active || !authState.authenticated) return;
        const result = await getSharedUserReaction(key, forceRefresh);
        if (!active || !result.ok) return;
        setUserReaction(result.vote);
        try {
          if (result.vote) {
            localStorage.setItem(`react:${key}`, result.vote);
          } else {
            localStorage.removeItem(`react:${key}`);
          }
        } catch {}
      } catch {}
    };

    const onReactionUpdated = (event: Event) => {
      const detail = (event as CustomEvent<ReactionUpdateDetail>).detail;
      if (!detail || String(detail.jobId) !== key) return;
      setUserReaction(detail.userReaction);
      if (typeof detail.likes === 'number') setLikes(detail.likes);
      if (typeof detail.dislikes === 'number') setDislikes(detail.dislikes);
    };

    readSaved();
    reconcileCloudReaction(false);

    const onAuthChanged = async () => {
      try {
        const authState = await getSharedAuthState();
        if (!active) return;
        if (!authState.authenticated) {
          setUserReaction(null);
          return;
        }
        await reconcileCloudReaction(true);
      } catch {}
    };

    window.addEventListener('storage', readSaved);
    window.addEventListener('auth_state_changed', onAuthChanged);
    window.addEventListener('portal_reactions_updated', onAuthChanged);
    window.addEventListener(REACTION_UPDATED_EVENT, onReactionUpdated);
    return () => {
      active = false;
      window.removeEventListener('storage', readSaved);
      window.removeEventListener('auth_state_changed', onAuthChanged);
      window.removeEventListener('portal_reactions_updated', onAuthChanged);
      window.removeEventListener(REACTION_UPDATED_EVENT, onReactionUpdated);
    };
  }, [jobId]);

  const handleReact = async (type: 'like' | 'dislike') => {
    if (loading) return;

    const key = String(jobId);
    setLoading(true);
    setErrorMsg('');
    const prevReaction = userReaction;
    const prevLikes = likes;
    const prevDislikes = dislikes;

    // Actualización optimista con soporte para alternar o retirar voto (CAND-019)
    const nextReaction: 'like' | 'dislike' | null = prevReaction === type ? null : type;
    const nextLikes = Math.max(0, prevLikes + (nextReaction === 'like' ? 1 : 0) - (prevReaction === 'like' ? 1 : 0));
    const nextDislikes = Math.max(0, prevDislikes + (nextReaction === 'dislike' ? 1 : 0) - (prevReaction === 'dislike' ? 1 : 0));

    setUserReaction(nextReaction);
    setLikes(nextLikes);
    setDislikes(nextDislikes);

    try {
      const res = await reactToJob(jobId, type);
      if (res.success) {
        const serverReaction = res.userReaction !== undefined ? res.userReaction : nextReaction;
        const serverLikes = typeof res.likes === 'number' ? res.likes : nextLikes;
        const serverDislikes = typeof res.dislikes === 'number' ? res.dislikes : nextDislikes;
        setUserReaction(serverReaction);
        setLikes(serverLikes);
        setDislikes(serverDislikes);
        try {
          if (serverReaction) {
            localStorage.setItem(`react:${key}`, serverReaction);
          } else {
            localStorage.removeItem(`react:${key}`);
          }
        } catch {}
        setSharedReaction({
          jobId: key,
          userReaction: serverReaction,
          likes: serverLikes,
          dislikes: serverDislikes,
        });
      } else {
        setUserReaction(prevReaction);
        setLikes(prevLikes);
        setDislikes(prevDislikes);
        try {
          if (prevReaction) {
            localStorage.setItem(`react:${key}`, prevReaction);
          } else {
            localStorage.removeItem(`react:${key}`);
          }
        } catch {}
        setErrorMsg(res.error || 'No se pudo guardar tu valoración. Inténtalo de nuevo.');
      }
    } catch {
      setUserReaction(prevReaction);
      setLikes(prevLikes);
      setDislikes(prevDislikes);
      try {
        if (prevReaction) {
          localStorage.setItem(`react:${key}`, prevReaction);
        } else {
          localStorage.removeItem(`react:${key}`);
        }
      } catch {}
      setErrorMsg('Error de conexión al valorar. Inténtalo de nuevo.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="inline-flex flex-col gap-1">
      <div className="inline-flex items-center gap-2 bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-[var(--r-md)] px-3 py-1.5">
        <span className="font-mono text-[13px] font-medium text-[var(--text-muted)] select-none pr-1">
          Valorar:
        </span>

        <button
          type="button"
          onClick={() => handleReact('like')}
          disabled={loading}
          title={userReaction === 'like' ? 'Quitar Me interesa' : 'Me interesa esta oferta'}
          aria-label={userReaction === 'like' ? 'Quitar Me interesa' : 'Me interesa esta oferta'}
          aria-pressed={userReaction === 'like'}
          className={`ui-btn-press min-h-[44px] flex items-center gap-1.5 px-3 py-1.5 rounded-[var(--r-sm)] text-[13px] font-mono tabular-nums font-medium border transition-colors cursor-pointer ${
            userReaction === 'like'
              ? 'bg-[var(--status-emerald-tint)] text-[var(--status-emerald)] border-[var(--status-emerald)]/40'
              : 'bg-[var(--bg-subtle)] text-[var(--text-secondary)] border-[var(--border-subtle)] hover:text-[var(--status-emerald)] hover:border-[var(--status-emerald)]/40'
          }`}
        >
          <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="1.75" viewBox="0 0 24 24" aria-hidden="true">
            <path strokeLinecap="round" strokeLinejoin="round" d="M14 9V5a3 3 0 00-3-3l-4 9v11h11.28a2 2 0 002-1.7l1.38-9a2 2 0 00-2-2.3H14zM7 22H4a2 2 0 01-2-2v-7a2 2 0 012-2h3" />
          </svg>
          <span>{likes}</span>
        </button>

        <button
          type="button"
          onClick={() => handleReact('dislike')}
          disabled={loading}
          title={userReaction === 'dislike' ? 'Quitar No me interesa' : 'No me interesa'}
          aria-label={userReaction === 'dislike' ? 'Quitar No me interesa' : 'No me interesa'}
          aria-pressed={userReaction === 'dislike'}
          className={`ui-btn-press min-h-[44px] flex items-center gap-1.5 px-3 py-1.5 rounded-[var(--r-sm)] text-[13px] font-mono tabular-nums font-medium border transition-colors cursor-pointer ${
            userReaction === 'dislike'
              ? 'bg-[var(--status-danger-tint)] text-[var(--status-danger)] border-[var(--status-danger)]/40'
              : 'bg-[var(--bg-subtle)] text-[var(--text-secondary)] border-[var(--border-subtle)] hover:text-[var(--status-danger)] hover:border-[var(--status-danger)]/40'
          }`}
        >
          <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="1.75" viewBox="0 0 24 24" aria-hidden="true">
            <path strokeLinecap="round" strokeLinejoin="round" d="M10 15v4a3 3 0 003 3l4-9V2H5.72a2 2 0 00-2 1.7l-1.38 9a2 2 0 002 2.3H10zM17 2h3a2 2 0 012 2v7a2 2 0 01-2 2h-3" />
          </svg>
          <span>{dislikes}</span>
        </button>
      </div>
      {errorMsg && (
        <span role="alert" className="text-[13px] text-[var(--status-danger)]">
          {errorMsg}
        </span>
      )}
    </div>
  );
}
