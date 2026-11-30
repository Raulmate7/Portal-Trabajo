"use client";
import React, { useState, useEffect } from 'react';

interface Job {
  id?: string | number;
  title: string;
  company: string;
  location: string;
  url_source: string;
  category?: string | null;
  salary?: string | null;
}

interface CompareJobButtonProps {
  job: Job;
}

export default function CompareJobButton({ job }: CompareJobButtonProps) {
  const [isCompared, setIsCompared] = useState(false);
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
    if (typeof window !== 'undefined' && job.id) {
      const compared = JSON.parse(localStorage.getItem('compared_jobs') || '[]');
      setIsCompared(compared.includes(String(job.id)));
    }

    const handleUpdate = () => {
      if (job.id) {
        const compared = JSON.parse(localStorage.getItem('compared_jobs') || '[]');
        setIsCompared(compared.includes(String(job.id)));
      }
    };

    window.addEventListener('compared_jobs_updated', handleUpdate);
    return () => window.removeEventListener('compared_jobs_updated', handleUpdate);
  }, [job.id]);

  const toggleCompare = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();

    if (!job.id) return;

    let compared = JSON.parse(localStorage.getItem('compared_jobs') || '[]');
    const jobIdStr = String(job.id);

    if (isCompared) {
      compared = compared.filter((id: string) => id !== jobIdStr);
      setIsCompared(false);
    } else {
      if (compared.length >= 3) {
        alert('Puedes comparar hasta un máximo de 3 ofertas simultáneamente.');
        return;
      }
      compared.push(jobIdStr);
      setIsCompared(true);
    }

    localStorage.setItem('compared_jobs', JSON.stringify(compared));
    window.dispatchEvent(new Event('compared_jobs_updated'));
  };

  if (!mounted || !job.id) return null;

  return (
    <button
      onClick={toggleCompare}
      className={`ui-btn-press w-11 h-11 rounded-[var(--r-md)] flex items-center justify-center transition-colors duration-150 border shrink-0 cursor-pointer ${
        isCompared
          ? 'bg-[var(--accent-tint)] text-[var(--accent-primary)] border-[var(--border-accent)]'
          : 'bg-[var(--bg-surface)] text-[var(--text-muted)] border-[var(--border-subtle)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] hover:border-[var(--border-strong)]'
      }`}
      title={isCompared ? "Quitar del comparador" : "Añadir al comparador"}
      aria-label={isCompared ? "Quitar del comparador" : "Añadir al comparador"}
      aria-pressed={isCompared}
    >
      <svg className="w-[18px] h-[18px]" fill="none" stroke="currentColor" strokeWidth="1.75" viewBox="0 0 24 24" aria-hidden="true">
        <path strokeLinecap="round" strokeLinejoin="round" d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 002 2h2a2 2 0 002-2z" />
      </svg>
    </button>
  );
}
