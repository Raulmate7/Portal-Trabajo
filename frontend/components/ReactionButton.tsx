'use client';

import { useState, useEffect } from 'react';
import { reactToJob } from '@/app/actions';
import { getSharedAuthState } from '@/lib/clientAuthState';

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
    const readSaved = () => {
      try {
        const saved = localStorage.getItem(`react:${jobId}`);
        setUserReaction(saved === 'like' || saved === 'dislike' ? saved : null);
      } catch {
        setUserReaction(null);
      }
    };
    const reconcileCloudReaction = async () => {
      try {
        const authState = await getSharedAuthState();
        if (!active || !authState.authenticated) return;
        const res = await fetch(`/api/auth/reactions?jobIds=${encodeURIComponent(jobId)}`, {
          cache: 'no-store',
        });
        if (!active || !res.ok) return;
        const data = await res.json().catch(() => null);
        const cloudVal = data?.reactions?.[String(jobId)];
        if (cloudVal === 'like' || cloudVal === 'dislike') {
          setUserReaction(cloudVal);
          try {
            localStorage.setItem(`react:${jobId}`, cloudVal);
          } catch {}
        }
      } catch {}
    };
    readSaved();
    reconcileCloudReaction();
    const onAuthChanged = () => {
      readSaved();
      reconcileCloudReaction();
    };
    window.addEventListener('storage', readSaved);
    window.addEventListener('auth_state_changed', onAuthChanged);
    return () => {
      active = false;
      window.removeEventListener('storage', readSaved);
      window.removeEventListener('auth_state_changed', onAuthChanged);
    };
  }, [jobId]);

  const handleReact = async (type: 'like' | 'dislike') => {
    if (loading) return;

    setLoading(true);
    setErrorMsg('');
    const prevReaction = userReaction;
    const prevLikes = likes;
    const prevDislikes = dislikes;

    // Actualización optimista con soporte para alternar o retirar voto (CAND-019)
    const nextReaction: 'like' | 'dislike' | null = prevReaction === type ? null : type;
    setUserReaction(nextReaction);
    setLikes((l) => l + (nextReaction === 'like' ? 1 : 0) - (prevReaction === 'like' ? 1 : 0));
    setDislikes((d) => d + (nextReaction === 'dislike' ? 1 : 0) - (prevReaction === 'dislike' ? 1 : 0));

    try {
      const res = await reactToJob(jobId, type);
      if (res.success) {
        const serverReaction = res.userReaction !== undefined ? res.userReaction : nextReaction;
        setUserReaction(serverReaction);
        if (typeof res.likes === 'number') setLikes(res.likes);
        if (typeof res.dislikes === 'number') setDislikes(res.dislikes);
        try {
          if (serverReaction) {
            localStorage.setItem(`react:${jobId}`, serverReaction);
          } else {
            localStorage.removeItem(`react:${jobId}`);
          }
        } catch {}
      } else {
        setUserReaction(prevReaction);
        setLikes(prevLikes);
        setDislikes(prevDislikes);
        setErrorMsg(res.error || 'No se pudo guardar tu valoración.');
      }
    } catch {
      setUserReaction(prevReaction);
      setLikes(prevLikes);
      setDislikes(prevDislikes);
      setErrorMsg('Error de conexión al valorar.');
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
