import Link from 'next/link';
import { getJobSlug } from '@/lib/slug';
import { formatSalaryEur } from '@/lib/salary';
import { extractJobTechs } from '@/lib/techExtract';
import CompanyLogo from './CompanyLogo';
import SaveJobButton from './SaveJobButton';
import CompareJobButton from './CompareJobButton';

interface FeaturedJob {
  id: string | number;
  title: string;
  title_es?: string | null;
  company: string;
  location: string;
  url_source?: string;
  description_snippet?: string | null;
  description_snippet_es?: string | null;
  work_mode?: string | null;
  skills_json?: string | string[] | null;
  seniority_level?: string | null;
  category?: string | null;
  salary?: string | null;
  salary_min?: number | null;
  salary_max?: number | null;
  salary_currency?: string | null;
  created_at: string;
}

const MONTHS_ES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const MONTHS_EN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function formatUtcShortDate(rawDate: string | undefined, isEnglish: boolean): string {
  if (!rawDate) return '';
  const d = new Date(rawDate);
  if (Number.isNaN(d.getTime())) return '';
  const day = d.getUTCDate();
  const month = (isEnglish ? MONTHS_EN : MONTHS_ES)[d.getUTCMonth()];
  return `${day} ${month}`;
}

export default function FeaturedJobCard({ job, lang }: { job: FeaturedJob; lang?: string }) {
  const isEnglish = lang === 'en';

  const jobSlug = getJobSlug(job);
  const queryParam = isEnglish ? '?lang=en' : '';
  const detailUrl = `/job/${jobSlug}${queryParam}`;

  const displayTitle = isEnglish ? job.title : (job.title_es || job.title);
  const displaySnippet = isEnglish
    ? (job.description_snippet || job.description_snippet_es || null)
    : (job.description_snippet_es || job.description_snippet || null);
  const displayDate = formatUtcShortDate(job.created_at, isEnglish);
  const detectedTechs = extractJobTechs(job);

  const { text: displaySalary, isKnown: hasKnownSalary } = formatSalaryEur(job, { isEnglish, includePeriod: true });

  return (
    <article className="relative group ledger-card ledger-card-interactive border-[var(--border-featured)] p-5 sm:p-6 overflow-hidden">
      {/* Acento lateral ámbar de 3px */}
      <span aria-hidden="true" className="absolute inset-y-0 left-0 w-[3px] bg-[var(--status-amber)]" />

      <div className="flex flex-col md:flex-row justify-between md:items-start gap-4">
        <div className="flex gap-3.5 items-start min-w-0 flex-1">
          <CompanyLogo company={job.company} size={11} />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-[var(--r-sm)] bg-[var(--status-amber-tint)] text-[var(--status-amber)] border border-[var(--border-featured)] font-mono text-[13px] font-medium">
                  {isEnglish ? 'Featured' : 'Destacada'}
                </span>
                {job.work_mode === 'remote' && (
                  <span className="font-mono text-[13px] font-medium px-2.5 py-0.5 rounded-[var(--r-sm)] bg-[var(--status-emerald-tint)] text-[var(--status-emerald)] border border-[var(--status-emerald)]/25 shrink-0">
                    {isEnglish ? 'Remote' : 'Remoto'}
                  </span>
                )}
              </div>
              <div className="flex items-center gap-1.5 relative z-10 md:hidden">
                <CompareJobButton job={{ ...job, url_source: job.url_source || '' }} />
                <SaveJobButton job={{ ...job, url_source: job.url_source || '' }} />
              </div>
            </div>

            <h2 className="text-[18px] sm:text-[20px] font-medium tracking-[-0.015em] text-[var(--text-primary)] leading-snug line-clamp-2 [overflow-wrap:anywhere]">
              <Link
                href={detailUrl}
                prefetch={true}
                rel="sponsored"
                className="after:absolute after:inset-0 after:z-0 focus:outline-none group-hover:text-[var(--accent-primary)] transition-colors duration-150"
              >
                {displayTitle}
              </Link>
            </h2>

            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 mt-1.5 text-[14px] text-[var(--text-secondary)]">
              <span title={job.company} className="font-medium text-[var(--text-primary)] truncate max-w-[220px]">
                {job.company}
              </span>
              <span className="text-[var(--text-muted)]" aria-hidden="true">·</span>
              <span title={job.location} className="truncate max-w-[220px]">{job.location}</span>
              {displayDate && (
                <>
                  <span className="text-[var(--text-muted)]" aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums text-[13px] text-[var(--text-muted)]">
                    {displayDate}
                  </span>
                </>
              )}
            </div>

            {displaySnippet && (
              <p className="text-[14px] text-[var(--text-secondary)] line-clamp-2 leading-relaxed mt-2.5 max-w-[72ch] [overflow-wrap:anywhere]">
                {displaySnippet}
              </p>
            )}

            <div className="flex flex-wrap items-center gap-2 mt-3 relative z-10">
              <span
                className={`font-mono tabular-nums text-[13px] font-medium px-2.5 py-1 rounded-[var(--r-sm)] border ${
                  hasKnownSalary
                    ? 'bg-[var(--status-emerald-tint)] text-[var(--status-emerald)] border-[var(--status-emerald)]/25'
                    : 'bg-[var(--bg-subtle)] text-[var(--text-muted)] border-[var(--border-subtle)]'
                }`}
              >
                {displaySalary}
              </span>
              {detectedTechs.map((t) => (
                <Link
                  key={t.query}
                  href={`/?q=${encodeURIComponent(t.label)}${isEnglish ? '&lang=en' : ''}`}
                  className="text-[12px] font-mono px-2.5 py-1 rounded-[var(--r-sm)] bg-[var(--bg-subtle)] text-[var(--text-secondary)] hover:text-[var(--accent-primary)] border border-[var(--border-subtle)] transition-colors"
                >
                  {t.label}
                </Link>
              ))}
            </div>
          </div>
        </div>

        <div className="shrink-0 flex items-center gap-2 md:justify-end">
          <div className="hidden md:flex items-center gap-1.5 relative z-10">
            <CompareJobButton job={{ ...job, url_source: job.url_source || '' }} />
            <SaveJobButton job={{ ...job, url_source: job.url_source || '' }} />
          </div>
          <span
            aria-hidden="true"
            className="btn-primary text-[15px] px-5"
          >
            {isEnglish ? 'View role' : 'Ver oferta'}
            <span>→</span>
          </span>
        </div>
      </div>
    </article>
  );
}
