import { ApplicationStatus } from '@/lib/savedJobsStorage';
import { SHARED_TECH_OPTIONS } from '@/lib/techOptions';

export interface SubscriberData {
  email: string;
  tech_keywords: string;
  location_pref: string;
  frequency: string;
  tech_keywords_json?: string | null;
  min_salary_pref?: number | null;
}

export interface SavedJob {
  id: string | number;
  title: string;
  company: string;
  location: string;
  salary?: string | null;
  applicationStatus?: ApplicationStatus;
  personalNote?: string;
  isExpired?: boolean;
  daysRemaining?: number | null;
}

export interface ActiveSessionInfo {
  id: string;
  device: string;
  createdAt: string | null;
  expiresAt: string | null;
  isCurrent: boolean;
}

export const TECH_LIST = SHARED_TECH_OPTIONS;
export const TECH_VALUE_SET = new Set(TECH_LIST.map((t) => t.value));

export const STATUS_LABELS: Record<ApplicationStatus, string> = {
  saved: 'Guardada',
  applied: 'Aplicada',
  interview: 'Entrevista',
  offer: 'Oferta',
  rejected: 'Descartada',
};
