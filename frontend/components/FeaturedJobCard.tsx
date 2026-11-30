import Link from 'next/link';
import { getJobSlug } from '@/lib/slug';
import { formatSalaryEur } from '@/lib/salary';
import CompanyLogo from './CompanyLogo';

interface FeaturedJob {
  id: string | number;
  title: string;
  title_es?: string | null;
  company: string;
  location: string;
  salary?: string | null;
  salary_min?: number | null;
  salary_max?: number | null;
  created_at: string;
}

export default function FeaturedJobCard({ job, lang }: { job: FeaturedJob; lang?: string }) {
  const isEnglish = lang === 'en';
  
  const createdDate = job.created_at ? new Date(job.created_at) : new Date();
  const diffTime = Math.abs(new Date().getTime() - createdDate.getTime());
  const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
  const isRecent = diffDays <= 1; 
  const isExpiringSoon = diffDays >= 25; 

  const jobSlug = getJobSlug(job);
  const queryParam = isEnglish ? '?lang=en' : '';
  const detailUrl = `/job/${jobSlug}${queryParam}`;

  const displayTitle = isEnglish ? job.title : (job.title_es || job.title);

  const { text: displaySalary, isKnown: hasKnownSalary } = formatSalaryEur(job, { isEnglish, includePeriod: true });

  return (
    <article className="relative group ledger-card ledger-card-interactive border-[var(--border-featured)] p-5 sm:p-6 overflow-hidden">
      {/* Acento lateral ámbar de 3px */}
      <span aria-hidden="true" className="absolute inset-y-0 left-0 w-[3px] bg-[var(--status-amber)]" />

      <div className="flex flex-col md:flex-row justify-between md:items-center gap-4">
        <div className="flex gap-3.5 items-start min-w-0 flex-1">
          <CompanyLogo company={job.company} size={11} />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2 mb-2">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-[var(--r-sm)] bg-[var(--status-amber-tint)] text-[var(--status-amber)] border border-[var(--border-featured)] font-mono text-[13px] font-medium">
                {isEnglish ? 'Featured' : 'Destacada'}
              </span>
              {isRecent && (
                <span className="font-mono text-[13px] font-medium px-2.5 py-0.5 rounded-[var(--r-sm)] bg-[var(--status-emerald-tint)] text-[var(--status-emerald)] border border-[var(--status-emerald)]/25 shrink-0">
                  {isEnglish ? 'New' : 'Reciente'}
                </span>
              )}
              {isExpiringSoon && (
                <span className="font-mono text-[13px] font-medium px-2.5 py-0.5 rounded-[var(--r-sm)] bg-[var(--status-amber-tint)] text-[var(--status-amber)] border border-[var(--border-featured)] shrink-0">
                  {isEnglish ? 'Closing soon' : 'Últimos días'}
                </span>
              )}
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
              <span className="text-[var(--text-muted)]" aria-hidden="true">·</span>
              <span className="font-mono tabular-nums text-[13px] text-[var(--text-muted)]">
                {new Date(job.created_at).toLocaleDateString(isEnglish ? 'en-GB' : 'es-ES')}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2 mt-3">
              <span
                className={`font-mono tabular-nums text-[13px] font-medium px-2.5 py-1 rounded-[var(--r-sm)] border ${
                  hasKnownSalary
                    ? 'bg-[var(--status-emerald-tint)] text-[var(--status-emerald)] border-[var(--status-emerald)]/25'
                    : 'bg-[var(--bg-subtle)] text-[var(--text-muted)] border-[var(--border-subtle)]'
                }`}
              >
                {displaySalary}
              </span>
            </div>
          </div>
        </div>

        <div className="shrink-0 flex items-center md:justify-end">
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
