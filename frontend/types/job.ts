/**
 * Tipos canónicos compartidos entre PostgreSQL/MySQL, lib/jobs y tarjetas UI (M01-015).
 */
export interface JobSummary {
  id: string | number;
  title: string;
  title_es?: string | null;
  company: string;
  location: string;
  url_source: string;
  description_snippet?: string | null;
  description_snippet_es?: string | null;
  salary?: string | null;
  salary_min?: number | null;
  salary_max?: number | null;
  salary_currency?: string | null;
  salary_min_eur?: number | null;
  work_mode?: string | null;
  skills_json?: string | string[] | null;
  seniority_level?: string | null;
  category?: string | null;
  is_featured?: boolean | number | null;
  created_at?: string;
}

export interface JobDetail extends JobSummary {
  slug?: string | null;
  source?: string | null;
  contract_type?: string | null;
  is_active?: boolean | number | null;
  moderation_status?: string | null;
  updated_at?: string | null;
  last_seen_at?: string | null;
  link_fail_count?: number | null;
  last_link_check_at?: string | null;
}

export type Job = JobSummary;
