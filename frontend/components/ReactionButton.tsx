"use client";

import { useState, useEffect } from "react";
import { reactToJob } from "@/app/actions";

interface Props {
  jobId: string;
  initialLikes: number;
  initialDislikes: number;
}

export default function ReactionButton({ jobId, initialLikes, initialDislikes }: Props) {
  const [likes, setLikes] = useState(initialLikes);
  const [dislikes, setDislikes] = useState(initialDislikes);
  const [userReaction, setUserReaction] = useState<"like" | "dislike" | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const saved = localStorage.getItem(`react:${jobId}`);
    if (saved === "like" || saved === "dislike") {
      setUserReaction(saved);
    }
  }, [jobId]);

  const handleReact = async (type: "like" | "dislike") => {
    if (userReaction || loading) return;

    setLoading(true);
    try {
      const res = await reactToJob(jobId, type);
      if (res.success) {
        localStorage.setItem(`react:${jobId}`, type);
        setUserReaction(type);
        if (type === "like") {
          setLikes((prev) => prev + 1);
        } else {
          setDislikes((prev) => prev + 1);
        }
      }
    } catch (error) {
      console.error("Fallo al enviar la reacción:", error);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="inline-flex items-center gap-2 bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-[var(--r-md)] px-3 py-1.5">
      <span className="font-mono text-[13px] font-medium text-[var(--text-muted)] select-none pr-1">
        Valorar:
      </span>

      <button
        onClick={() => handleReact("like")}
        disabled={!!userReaction || loading}
        title="Me interesa esta oferta"
        aria-label="Me interesa esta oferta"
        aria-pressed={userReaction === "like"}
        className={`ui-btn-press min-h-[44px] flex items-center gap-1.5 px-3 py-1.5 rounded-[var(--r-sm)] text-[13px] font-mono tabular-nums font-medium border transition-colors ${
          userReaction === "like"
            ? "bg-[var(--status-emerald-tint)] text-[var(--status-emerald)] border-[var(--status-emerald)]/30"
            : userReaction
            ? "opacity-40 cursor-not-allowed text-[var(--text-muted)] border-transparent"
            : "bg-[var(--bg-subtle)] text-[var(--text-secondary)] border-[var(--border-subtle)] hover:text-[var(--status-emerald)] hover:border-[var(--status-emerald)]/40 cursor-pointer"
        }`}
      >
        <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="1.75" viewBox="0 0 24 24" aria-hidden="true">
          <path strokeLinecap="round" strokeLinejoin="round" d="M14 9V5a3 3 0 00-3-3l-4 9v11h11.28a2 2 0 002-1.7l1.38-9a2 2 0 00-2-2.3H14zM7 22H4a2 2 0 01-2-2v-7a2 2 0 012-2h3" />
        </svg>
        <span>{likes}</span>
      </button>

      <button
        onClick={() => handleReact("dislike")}
        disabled={!!userReaction || loading}
        title="No me interesa"
        aria-label="No me interesa"
        aria-pressed={userReaction === "dislike"}
        className={`ui-btn-press min-h-[44px] flex items-center gap-1.5 px-3 py-1.5 rounded-[var(--r-sm)] text-[13px] font-mono tabular-nums font-medium border transition-colors ${
          userReaction === "dislike"
            ? "bg-[var(--status-danger-tint)] text-[var(--status-danger)] border-[var(--status-danger)]/30"
            : userReaction
            ? "opacity-40 cursor-not-allowed text-[var(--text-muted)] border-transparent"
            : "bg-[var(--bg-subtle)] text-[var(--text-secondary)] border-[var(--border-subtle)] hover:text-[var(--status-danger)] hover:border-[var(--status-danger)]/40 cursor-pointer"
        }`}
      >
        <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="1.75" viewBox="0 0 24 24" aria-hidden="true">
          <path strokeLinecap="round" strokeLinejoin="round" d="M10 15v4a3 3 0 003 3l4-9V2H5.72a2 2 0 00-2 1.7l-1.38 9a2 2 0 002 2.3H10zM17 2h3a2 2 0 012 2v7a2 2 0 01-2 2h-3" />
        </svg>
        <span>{dislikes}</span>
      </button>
    </div>
  );
}
