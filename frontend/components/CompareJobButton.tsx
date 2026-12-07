'use client';
import React, { useState, useEffect } from 'react';
import { readComparedJobIds, writeComparedJobIds } from '@/lib/savedJobsStorage';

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
  const [limitNotice, setLimitNotice] = useState(false);

  useEffect(() => {
    setMounted(true);
    const syncState = () => {
      if (!job.id) return;
      setIsCompared(readComparedJobIds().includes(String(job.id)));
    };
    syncState();

    window.addEventListener('compared_jobs_updated', syncState);
    window.addEventListener('storage', syncState);
    return () => {
      window.removeEventListener('compared_jobs_updated', syncState);
      window.removeEventListener('storage', syncState);
    };
  }, [job.id]);

  useEffect(() => {
    if (!limitNotice) return;
    const t = setTimeout(() => setLimitNotice(false), 3500);
    return () => clearTimeout(t);
  }, [limitNotice]);

  const toggleCompare = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();

    if (!job.id) return;

    const compared = readComparedJobIds();
    const jobIdStr = String(job.id);

    if (compared.includes(jobIdStr)) {
      writeComparedJobIds(compared.filter((id) => id !== jobIdStr));
      setIsCompared(false);
      setLimitNotice(false);
    } else {
      if (compared.length >= 3) {
        setLimitNotice(true);
        return;
      }
      writeComparedJobIds([...compared, jobIdStr]);
      setIsCompared(true);
      setLimitNotice(false);
    }
  };

  if (!mounted || !job.id) return null;

  return (
    <div className="relative inline-flex items-center">
      <button
        type="button"
        onClick={toggleCompare}
        className={`ui-btn-press w-11 h-11 rounded-[var(--r-md)] flex items-center justify-center transition-colors duration-150 border shrink-0 cursor-pointer ${
          isCompared
            ? 'bg-[var(--accent-tint)] text-[var(--accent-primary)] border-[var(--border-accent)]'
            : 'bg-[var(--bg-surface)] text-[var(--text-muted)] border-[var(--border-subtle)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] hover:border-[var(--border-strong)]'
        }`}
        title={isCompared ? 'Quitar del comparador' : 'Añadir al comparador (máx. 3)'}
        aria-label={isCompared ? 'Quitar del comparador' : 'Añadir al comparador'}
        aria-pressed={isCompared}
      >
        <svg className="w-[18px] h-[18px]" fill="none" stroke="currentColor" strokeWidth="1.75" viewBox="0 0 24 24" aria-hidden="true">
          <path strokeLinecap="round" strokeLinejoin="round" d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 002 2h2a2 2 0 002-2z" />
        </svg>
      </button>
      {limitNotice && (
        <span
          role="status"
          aria-live="polite"
          className="absolute right-0 bottom-full mb-2 z-[90] whitespace-nowrap px-3 py-2 rounded-[var(--r-md)] bg-[var(--p-inv-bg)] text-[var(--p-inv-ink)] border border-[var(--border-strong)] shadow-[var(--shadow-overlay)] text-[13px] font-medium"
        >
          Máximo 3 ofertas en el comparador
        </span>
      )}
    </div>
  );
}
