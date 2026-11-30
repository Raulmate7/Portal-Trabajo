'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { getJobSlug } from '@/lib/slug';

interface ViewedJob {
  id: string | number;
  title: string;
  company: string;
  location: string;
  salary?: string | null;
}

export function RecentlyViewedTracker({ job }: { job: ViewedJob }) {
  useEffect(() => {
    if (!job || !job.id) return;
    
    try {
      const storageKey = 'recently-viewed-jobs';
      const raw = localStorage.getItem(storageKey);
      let list: ViewedJob[] = raw ? JSON.parse(raw) : [];
      
      // Asegurarse de que no haya duplicados
      list = list.filter((j) => j.id.toString() !== job.id.toString());
      
      // Añadir la actual al principio
      list.unshift({
        id: job.id,
        title: job.title,
        company: job.company,
        location: job.location,
        salary: job.salary,
      });
      
      // Limitar a los 10 últimos
      if (list.length > 10) {
        list = list.slice(0, 10);
      }
      
      localStorage.setItem(storageKey, JSON.stringify(list));
    } catch (error) {
      console.error('Error tracking recently viewed job:', error);
    }
  }, [job]);

  return null; // Componente invisible
}

export function RecentlyViewedList({ lang = 'es' }: { lang?: string }) {
  const [list, setList] = useState<ViewedJob[]>([]);
  const isEnglish = lang === 'en';

  useEffect(() => {
    try {
      const storageKey = 'recently-viewed-jobs';
      const raw = localStorage.getItem(storageKey);
      if (raw) {
        setList(JSON.parse(raw));
      }
    } catch (error) {
      console.error('Error reading recently viewed jobs:', error);
    }
  }, []);

  if (list.length === 0) {
    return null; // Ocultar si no hay historial
  }

  const queryParam = isEnglish ? '?lang=en' : '';

  return (
    <div className="ledger-card p-5">
      <h3 className="font-mono text-[13px] font-medium uppercase tracking-wider text-[var(--text-muted)] mb-4">
        {isEnglish ? 'Recently Viewed' : 'Vistos recientemente'}
      </h3>
      
      <div className="space-y-3">
        {list.map((job) => {
          const jobSlug = getJobSlug({ ...job, id: job.id });
          const detailUrl = `/job/${jobSlug}${queryParam}`;
          
          return (
            <div key={job.id} className="group border-b border-[var(--border-subtle)] pb-2.5 last:border-b-0 last:pb-0">
              <Link href={detailUrl} className="block min-h-[44px] flex flex-col justify-center">
                <h4 className="text-[14px] font-medium text-[var(--text-primary)] group-hover:text-[var(--accent-primary)] transition-colors line-clamp-1">
                  {job.title}
                </h4>
                <div className="flex items-center gap-2 text-[13px] text-[var(--text-secondary)] mt-0.5">
                  <span className="truncate">{job.company}</span>
                  <span className="text-[var(--text-muted)]">·</span>
                  <span className="truncate">{job.location}</span>
                </div>
              </Link>
            </div>
          );
        })}
      </div>
    </div>
  );
}
