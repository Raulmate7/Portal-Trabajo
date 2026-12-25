'use client';

import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useSearchParams } from 'next/navigation';
import Link from 'next/link';
import AdBanner from './AdBanner';
import JobCard from './JobCard';
import JobCardSkeleton from './JobCardSkeleton';
import type { JobSummary } from '@/types/job';

interface LoadMoreJobsProps {
  lang?: string;
  initiallyHasMore: boolean;
  initialPage?: number;
  initialIds?: string[];
  initialCursor?: { createdAt: string; id: string } | null;
}

export default function LoadMoreJobs({
  lang = 'es',
  initiallyHasMore,
  initialPage = 1,
  initialIds = [],
  initialCursor = null,
}: LoadMoreJobsProps) {
  const isEnglish = lang === 'en';
  const searchParams = useSearchParams();

  const startNextPage = Math.max(2, initialPage + 1);
  const [jobs, setJobs] = useState<JobSummary[]>([]);
  const [page, setPage] = useState(startNextPage);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [hasMore, setHasMore] = useState(initiallyHasMore);

  const sentinelRef = useRef<HTMLDivElement | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const jobsRef = useRef<JobSummary[]>([]);
  const pageRef = useRef<number>(startNextPage);
  const loadingRef = useRef<boolean>(false);

  const seenIdsRef = useRef<Set<string>>(new Set(initialIds.map((x) => String(x))));
  const cursorRef = useRef<{ createdAt: string; id: string } | null>(initialCursor);

  jobsRef.current = jobs;
  pageRef.current = page;

  const q = searchParams.get('q') || '';
  const location = searchParams.get('location') || searchParams.get('ubicacion') || '';
  const minSalary = searchParams.get('min_salary') || '';
  const modality = searchParams.get('modality') || '';
  const dateRange = searchParams.get('date_range') || '';
  const experience = searchParams.get('experience') || '';
  const withSalary = searchParams.get('with_salary') || '';
  const sort = searchParams.get('sort') || '';

  // Resetear estados cuando cambian los filtros o página SSR inicial en la URL
  useEffect(() => {
    const nextStart = Math.max(2, initialPage + 1);
    setJobs([]);
    setPage(nextStart);
    pageRef.current = nextStart;
    seenIdsRef.current = new Set(initialIds.map((x) => String(x)));
    cursorRef.current = initialCursor;
    setHasMore(initiallyHasMore);
    setLoadError(false);
  }, [q, location, minSalary, modality, dateRange, experience, withSalary, sort, initiallyHasMore, initialPage, initialIds, initialCursor]);

  const loadMore = useCallback(async () => {
    if (loadingRef.current) return;
    loadingRef.current = true;
    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;
    setLoading(true);
    setLoadError(false);

    const currentPage = pageRef.current;
    const currentJobs = jobsRef.current;

    try {
      const params = new URLSearchParams();
      if (q) params.set('q', q);
      if (location) params.set('location', location);
      if (minSalary) params.set('min_salary', minSalary);
      if (modality) params.set('modality', modality);
      if (dateRange) params.set('date_range', dateRange);
      if (experience) params.set('experience', experience);
      if (withSalary) params.set('with_salary', withSalary);
      if (sort) params.set('sort', sort);
      params.set('page', String(currentPage));
      params.set('meta', '1');
      if (lang === 'en') params.set('lang', 'en');
      if (sort !== 'salary' && !q) {
        const lastLoaded = currentJobs.length > 0 ? currentJobs[currentJobs.length - 1] : null;
        if (lastLoaded?.created_at && lastLoaded?.id) {
          const rawTs = String(lastLoaded.created_at);
          const sqlDate = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/.test(rawTs)
            ? rawTs.slice(0, 19)
            : new Date(lastLoaded.created_at).toISOString().slice(0, 19).replace('T', ' ');
          params.set('before_created_at', sqlDate);
          params.set('before_id', String(lastLoaded.id));
        } else if (cursorRef.current) {
          params.set('before_created_at', cursorRef.current.createdAt);
          params.set('before_id', cursorRef.current.id);
        }
      }

      const response = await fetch(`/api/jobs?${params.toString()}`, {
        signal: controller.signal,
      });
      if (!response.ok) throw new Error('Failed to fetch jobs');

      const data = await response.json();
      const newJobs: JobSummary[] = Array.isArray(data) ? data : (data.jobs || []);
      const serverHasMore = Array.isArray(data) ? newJobs.length >= 20 : Boolean(data.hasMore);

      if (newJobs.length === 0) {
        setHasMore(false);
      } else {
        const dedupedIncoming = newJobs.filter((j) => {
          const key = String(j.id);
          if (seenIdsRef.current.has(key)) return false;
          seenIdsRef.current.add(key);
          return true;
        });
        if (dedupedIncoming.length > 0) {
          setJobs((prev) => [...prev, ...dedupedIncoming]);
          const tail = dedupedIncoming[dedupedIncoming.length - 1];
          if (tail?.created_at && tail?.id) {
            const rawTs = String(tail.created_at);
            const sqlDate = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/.test(rawTs)
              ? rawTs.slice(0, 19)
              : new Date(tail.created_at).toISOString().slice(0, 19).replace('T', ' ');
            cursorRef.current = { createdAt: sqlDate, id: String(tail.id) };
          }
        }
        const nextP = currentPage + 1;
        setPage(nextP);
        pageRef.current = nextP;
        // R3-M01-015: No mutar ?page=N con replaceState para preservar scroll/contexto al volver de /job/[id]
        setHasMore(serverHasMore);
      }
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') {
        return;
      }
      console.error('Error loading more jobs:', error);
      setLoadError(true);
    } finally {
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null;
      }
      loadingRef.current = false;
      setLoading(false);
    }
  }, [q, location, minSalary, modality, dateRange, experience, withSalary, sort, lang]);

  // Cancelar peticiones en vuelo si cambian filtros o al desmontar
  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
    };
  }, [q, location, minSalary, modality, dateRange, experience, withSalary, sort, lang]);

  // Scroll infinito automático usando IntersectionObserver estable
  useEffect(() => {
    if (!hasMore || loading || loadError) return;

    const sentinel = sentinelRef.current;
    if (!sentinel) return;

    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (entry && entry.isIntersecting) {
          loadMore();
        }
      },
      {
        rootMargin: '400px',
      }
    );

    observer.observe(sentinel);
    return () => {
      observer.disconnect();
    };
  }, [hasMore, loading, loadError, loadMore]);

  return (
    <div className="space-y-4">
      {jobs.map((job, index) => (
        <React.Fragment key={job.id}>
          {index > 0 && index % 10 === 0 && (
            <div className="my-4">
              <AdBanner variant="inline" />
            </div>
          )}

          <JobCard
            job={{ ...job, url_source: job.url_source || '' }}
            lang={lang}
            variant="feed"
          />
        </React.Fragment>
      ))}

      {hasMore && !loadError && (
        <div ref={sentinelRef} id="infinite-scroll-sentinel" className="h-1 w-full" />
      )}

      {loading && (
        <div className="space-y-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <JobCardSkeleton key={`skeleton-${i}`} />
          ))}
        </div>
      )}

      {loadError && !loading && (
        <div role="alert" className="ledger-card p-4 flex flex-wrap items-center justify-between gap-3 border-[var(--border-featured)]">
          <span className="text-[14px] text-[var(--text-secondary)]">
            {isEnglish ? 'Could not load more job offers right now.' : 'No se pudieron cargar más ofertas en este momento.'}
          </span>
          <button
            type="button"
            onClick={loadMore}
            className="btn-secondary text-[14px] min-h-[44px]"
          >
            {isEnglish ? 'Retry' : 'Reintentar carga'}
          </button>
        </div>
      )}

      {hasMore && !loading && !loadError && (() => {
        const nextParams = new URLSearchParams();
        if (q) nextParams.set('q', q);
        if (location) nextParams.set('location', location);
        if (minSalary) nextParams.set('min_salary', minSalary);
        if (modality) nextParams.set('modality', modality);
        if (dateRange) nextParams.set('date_range', dateRange);
        if (experience) nextParams.set('experience', experience);
        if (withSalary) nextParams.set('with_salary', withSalary);
        if (sort) nextParams.set('sort', sort);
        if (lang === 'en') nextParams.set('lang', 'en');
        nextParams.set('page', page.toString());
        const basePath = lang === 'en' ? '/en' : '/';
        const nextPageHref = `${basePath}?${nextParams.toString()}`;

        return (
          <div className="flex flex-col items-center gap-3 pt-4">
            <button
              onClick={loadMore}
              disabled={loading}
              className="btn-secondary text-[15px] disabled:opacity-60"
            >
              <span>{isEnglish ? 'Load more offers' : 'Cargar más ofertas'}</span>
            </button>
            <Link
              href={nextPageHref}
              rel="next"
              className="text-[13px] font-mono text-[var(--text-muted)] hover:text-[var(--accent-primary)] underline-offset-2 hover:underline transition-colors"
            >
              {isEnglish ? `Page ${page}` : `Página ${page}`}
            </Link>
          </div>
        );
      })()}
    </div>
  );
}
