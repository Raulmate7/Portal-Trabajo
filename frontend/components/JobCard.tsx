"use client";
import React from 'react';
import Link from 'next/link';
import { getJobSlug } from '@/lib/slug';
import { formatSalaryEur } from '@/lib/salary';
import {
  computeMatchedSubscriberKeywords,
  extractJobTechs,
  SALARY_TECH_SLUGS,
} from '@/lib/techExtract';
import SaveJobButton from './SaveJobButton';
import CompareJobButton from './CompareJobButton';
import CompanyLogo from './CompanyLogo';
import { readLocalAppliedJobIds, readLocalRecentlyViewedIds } from '@/lib/savedJobsStorage';
import { stripSourcePrefix } from '@/lib/seoThresholds';
import type { JobSummary } from '@/types/job';

interface JobCardProps {
  job: JobSummary;
  lang?: string;
  prefetch?: boolean;
  variant?: 'default' | 'feed';
}

const MONTHS_ES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const MONTHS_EN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

let cachedSubKeywords: string[] | null = null;
let cachedAppliedSet: Set<string> | null = null;
let cachedViewedSet: Set<string> | null = null;

function readSubscriberKeywordsCached(): string[] {
  if (typeof window === 'undefined') return [];
  if (cachedSubKeywords !== null) return cachedSubKeywords;
  try {
    const rawKws = localStorage.getItem('subscriber_tech_keywords') || '';
    cachedSubKeywords = rawKws.split(',').map((k) => k.trim().toLowerCase()).filter(Boolean);
  } catch {
    cachedSubKeywords = [];
  }
  return cachedSubKeywords;
}

function readAppliedSetCached(): Set<string> {
  if (cachedAppliedSet === null) {
    cachedAppliedSet = new Set(readLocalAppliedJobIds());
  }
  return cachedAppliedSet;
}

function readViewedSetCached(): Set<string> {
  if (cachedViewedSet === null) {
    cachedViewedSet = new Set(readLocalRecentlyViewedIds());
  }
  return cachedViewedSet;
}

function formatDeterministicShortDate(date: Date, isEnglish: boolean): string {
  const day = date.getUTCDate();
  const month = (isEnglish ? MONTHS_EN : MONTHS_ES)[date.getUTCMonth()];
  return `${day} ${month}`;
}

export default function JobCard({ job, lang, prefetch, variant = 'default' }: JobCardProps) {
  const isEnglish = lang === 'en';
  const [compatScore, setCompatScore] = React.useState<number | null>(null);
  const [matchedKws, setMatchedKws] = React.useState<string[]>([]);
  const [nowMs, setNowMs] = React.useState<number | null>(null);
  const [isApplied, setIsApplied] = React.useState(false);
  const [isViewed, setIsViewed] = React.useState(false);

  React.useEffect(() => {
    setNowMs(Date.now());
  }, []);

  React.useEffect(() => {
    const jobIdStr = job.id !== undefined && job.id !== null ? String(job.id) : '';
    const syncAppliedAndViewed = () => {
      if (!jobIdStr) return;
      setIsApplied(readAppliedSetCached().has(jobIdStr));
      setIsViewed(readViewedSetCached().has(jobIdStr));
    };
    const onAppliedUpdated = () => {
      cachedAppliedSet = null;
      syncAppliedAndViewed();
    };
    const onViewedUpdated = () => {
      cachedViewedSet = null;
      syncAppliedAndViewed();
    };
    syncAppliedAndViewed();
    window.addEventListener('applied_jobs_changed', onAppliedUpdated);
    window.addEventListener('recently_viewed_updated', onViewedUpdated);
    window.addEventListener('storage', onAppliedUpdated);
    return () => {
      window.removeEventListener('applied_jobs_changed', onAppliedUpdated);
      window.removeEventListener('recently_viewed_updated', onViewedUpdated);
      window.removeEventListener('storage', onAppliedUpdated);
    };
  }, [job.id]);

  React.useEffect(() => {
    const computeScore = () => {
      const kws = readSubscriberKeywordsCached();
      if (kws.length === 0) {
        setCompatScore(null);
        setMatchedKws([]);
        return;
      }
      const res = computeMatchedSubscriberKeywords(job, kws);
      setCompatScore(res.score);
      setMatchedKws(res.matchedKeywords);
    };

    computeScore();

    const refresh = () => {
      cachedSubKeywords = null;
      computeScore();
    };
    window.addEventListener('storage', refresh);
    window.addEventListener('subscriber_prefs_updated', refresh);
    return () => {
      window.removeEventListener('storage', refresh);
      window.removeEventListener('subscriber_prefs_updated', refresh);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [job.title, job.title_es, job.description_snippet, job.description_snippet_es, job.skills_json]);

  const createdDate = job.created_at ? new Date(job.created_at) : null;
  const hasValidDate = Boolean(createdDate && !Number.isNaN(createdDate.getTime()));
  const diffMs = hasValidDate && createdDate && nowMs !== null ? Math.max(0, nowMs - createdDate.getTime()) : null;
  const diffHours = diffMs !== null ? Math.floor(diffMs / (1000 * 60 * 60)) : null;
  const diffDays = diffMs !== null ? Math.floor(diffMs / (1000 * 60 * 60 * 24)) : null;
  const isRecent = diffDays !== null ? diffDays <= 1 : false;
  const isExpiringSoon = diffDays !== null ? diffDays >= 38 && diffDays < 45 : false;
  const isFeatured = Boolean(job.is_featured);

  const normalizedModality = (() => {
    const mode = String(job.work_mode || '').trim().toLowerCase();
    const locLower = String(job.location || '').trim().toLowerCase();
    if (mode === 'remote' || mode === 'remoto' || locLower.includes('remoto') || locLower.includes('remote') || locLower.includes('teletrabajo')) {
      return isEnglish ? 'Remote' : 'Remoto';
    }
    if (mode === 'hybrid' || mode === 'hibrido' || mode === 'híbrido' || locLower.includes('híbrido') || locLower.includes('hibrido') || locLower.includes('hybrid')) {
      return isEnglish ? 'Hybrid' : 'Híbrido';
    }
    return null;
  })();

  const relativeTime = hasValidDate && createdDate
    ? diffHours !== null && diffDays !== null
      ? diffHours < 1
        ? isEnglish ? 'just now' : 'ahora'
        : diffHours < 24
          ? isEnglish ? `${diffHours}h ago` : `hace ${diffHours}h`
          : isEnglish ? `${diffDays}d ago` : `hace ${diffDays}d`
      : formatDeterministicShortDate(createdDate, isEnglish)
    : null;

  const textToLower = `${job.title} ${job.description_snippet || ''}`.toLowerCase();
  const isUrgent = textToLower.includes('urgente') || textToLower.includes('incorporación inmediata') || textToLower.includes('incorporacion inmediata') || textToLower.includes('urgent');

  const jobSlug = job.id ? getJobSlug({ ...job, id: job.id }) : '';
  const queryParam = '';
  const detailUrl = job.id ? `/job/${jobSlug}${queryParam}` : job.url_source;

  const displayTitle = isEnglish ? job.title : (job.title_es || job.title);

  const priorityBadges: Array<{ key: string; label: string; tone: 'accent' | 'danger' | 'emerald' | 'amber' }> = [];
  if (compatScore !== null) {
    priorityBadges.push({
      key: 'compat',
      label: `${compatScore}% ${isEnglish ? 'match' : 'match'}`,
      tone: 'accent',
    });
  }
  if (isUrgent) {
    priorityBadges.push({
      key: 'urgent',
      label: isEnglish ? 'Urgent' : 'Urgente',
      tone: 'danger',
    });
  }
  if (isRecent) {
    priorityBadges.push({
      key: 'recent',
      label: isEnglish ? 'New' : 'Reciente',
      tone: 'emerald',
    });
  }
  if (isExpiringSoon) {
    priorityBadges.push({
      key: 'expiring',
      label: isEnglish ? 'Closing soon' : 'Últimos días',
      tone: 'amber',
    });
  }
  const visibleBadges = priorityBadges.slice(0, 2);

  const badgeToneClasses: Record<'accent' | 'danger' | 'emerald' | 'amber', string> = {
    accent: 'bg-[var(--accent-tint)] text-[var(--accent-primary)] border-[var(--border-accent)]',
    danger: 'bg-[var(--status-danger-tint)] text-[var(--status-danger)] border-[var(--status-danger)]/25',
    emerald: 'bg-[var(--status-emerald-tint)] text-[var(--status-emerald)] border-[var(--status-emerald)]/25',
    amber: 'bg-[var(--status-amber-tint)] text-[var(--status-amber)] border-[var(--border-featured)]',
  };

  const { text: displaySalary, isKnown: hasKnownSalary } = formatSalaryEur(job, { isEnglish });
  const rawDisplaySnippet = isEnglish
    ? (job.description_snippet || job.description_snippet_es || null)
    : (job.description_snippet_es || job.description_snippet || null);
  const displaySnippet = stripSourcePrefix(rawDisplaySnippet) || null;

  const detectedTechs = extractJobTechs(job);
  const salaryTech = detectedTechs.find((t) => SALARY_TECH_SLUGS.has(t.query))?.query || null;

  return (
    <article
      data-variant={variant}
      data-sponsored={isFeatured ? 'true' : undefined}
      className="relative group ledger-card ledger-card-interactive p-5 sm:p-6 flex flex-col h-full"
    >
      {isFeatured && (
        <span aria-hidden="true" className="absolute inset-y-0 left-0 w-[3px] rounded-l-[var(--r-lg)] bg-[var(--status-amber)]" />
      )}

      {/* Cabecera: Logo + Título (stretched link) + Acciones rápidas (44x44px) */}
      <div className="flex justify-between items-start gap-3">
        <div className="flex gap-3.5 items-start min-w-0 flex-1">
          <CompanyLogo company={job.company} size={10} />
          <div className="min-w-0 flex-1 flex flex-col gap-1">
            <h3 className="text-[17px] font-medium tracking-[-0.015em] text-[var(--text-primary)] leading-snug line-clamp-2 [overflow-wrap:anywhere]">
              <Link
                href={detailUrl}
                prefetch={prefetch}
                rel={isFeatured ? 'sponsored' : undefined}
                className="after:absolute after:inset-0 after:z-0 focus:outline-none group-hover:text-[var(--accent-primary)] transition-colors duration-150"
              >
                {displayTitle}
              </Link>
            </h3>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[14px] text-[var(--text-secondary)]">
              <span title={job.company} className="font-medium text-[var(--text-primary)] truncate max-w-[200px]">
                {job.company}
              </span>
              <span className="text-[var(--text-muted)]" aria-hidden="true">·</span>
              <span title={job.location} className="truncate max-w-[200px]">{job.location}</span>
              {relativeTime && (
                <>
                  <span className="text-[var(--text-muted)]" aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums text-[13px] text-[var(--text-muted)]">
                    {relativeTime}
                  </span>
                </>
              )}
              {(isApplied || isViewed) && (
                <>
                  <span className="text-[var(--text-muted)]" aria-hidden="true">·</span>
                  <span
                    className={`font-mono text-[12px] font-medium ${
                      isApplied ? 'text-[var(--status-emerald)]' : 'text-[var(--text-muted)]'
                    }`}
                  >
                    {isApplied
                      ? isEnglish ? 'Applied' : 'Solicitada'
                      : isEnglish ? 'Viewed' : 'Vista'}
                  </span>
                </>
              )}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0 relative z-10">
          <CompareJobButton job={job} />
          <SaveJobButton job={job} />
        </div>
      </div>

      {/* Metadatos técnicos: Salario mono + Máx 2 badges prioritarios (suelo >= 13px) */}
      <div className="flex flex-wrap items-center gap-2 mt-3">
        <span
          className={`font-mono tabular-nums text-[13px] font-medium px-2.5 py-1 rounded-[var(--r-sm)] border shrink-0 ${
            hasKnownSalary
              ? 'bg-[var(--status-emerald-tint)] text-[var(--status-emerald)] border-[var(--status-emerald)]/25'
              : 'bg-[var(--bg-subtle)] text-[var(--text-muted)] border-[var(--border-subtle)]'
          }`}
        >
          {hasKnownSalary ? displaySalary : (isEnglish ? 'Salary not disclosed' : 'Salario no publicado')}
        </span>

        {isFeatured && (
          <span className="font-mono text-[13px] font-medium px-2.5 py-1 rounded-[var(--r-sm)] border bg-[var(--status-amber-tint)] text-[var(--status-amber)] border-[var(--border-featured)] shrink-0">
            {isEnglish ? 'Featured' : 'Destacada'}
          </span>
        )}

        {normalizedModality && (
          <span className="font-mono text-[13px] font-medium px-2.5 py-1 rounded-[var(--r-sm)] border bg-[var(--bg-subtle)] text-[var(--text-secondary)] border-[var(--border-subtle)] shrink-0">
            {normalizedModality}
          </span>
        )}

        {visibleBadges.map((badge) => (
          <span
            key={badge.key}
            title={badge.key === 'compat' && matchedKws.length > 0 ? `${isEnglish ? 'Matches' : 'Coincide con'}: ${matchedKws.join(', ')}` : undefined}
            aria-label={badge.key === 'compat' && matchedKws.length > 0 ? `${badge.label}. ${isEnglish ? 'Matches' : 'Coincide con'}: ${matchedKws.join(', ')}` : undefined}
            className={`font-mono tabular-nums text-[13px] font-medium px-2.5 py-1 rounded-[var(--r-sm)] border shrink-0 ${badgeToneClasses[badge.tone]}`}
          >
            {badge.label}
          </span>
        ))}
      </div>

      {/* Snippet (máx 72ch) */}
      {displaySnippet && (
        <p className="text-[14px] text-[var(--text-secondary)] line-clamp-2 leading-relaxed mt-3 max-w-[72ch] [overflow-wrap:anywhere]">
          {displaySnippet}
        </p>
      )}

      {/* Pie de tarjeta */}
      <div className="mt-auto pt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-subtle)]/70">
        <div className="flex flex-wrap items-center gap-1.5 relative z-10">
          {detectedTechs.map((t) => (
            <Link
              key={t.query}
              href={isEnglish ? `/en/trabajos/${t.query}` : `/trabajos/${t.query}`}
              className="text-[13px] font-mono font-medium min-h-[44px] inline-flex items-center px-3 py-1 rounded-[var(--r-sm)] bg-[var(--bg-subtle)] text-[var(--text-secondary)] hover:text-[var(--accent-primary)] border border-[var(--border-subtle)] hover:border-[var(--border-accent)] transition-colors"
            >
              {t.label}
            </Link>
          ))}
          {salaryTech && (
            <Link
              href={`/salarios/${salaryTech}`}
              rel="nofollow"
              className="text-[13px] font-mono text-[var(--text-muted)] hover:text-[var(--accent-primary)] transition-colors inline-flex items-center gap-1 ml-1"
            >
              {isEnglish ? 'Salaries' : 'Salarios'}
              <span aria-hidden="true">→</span>
            </Link>
          )}
        </div>

        <span
          aria-hidden="true"
          className="text-[14px] font-medium text-[var(--text-muted)] group-hover:text-[var(--accent-primary)] transition-colors inline-flex items-center gap-1"
        >
          {isEnglish ? 'View role' : 'Ver oferta'}
          <span>→</span>
        </span>
      </div>
    </article>
  );
}
