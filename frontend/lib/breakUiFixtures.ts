export type BreakUiDatasetKey = 'demo' | 'worst' | 'empty' | 'one' | 'huge';

import type { JobSummary } from '../types/job';
export type BreakUiJob = JobSummary;

export interface BreakUiSalaryData {
  count: number;
  average: number | null;
  median: number | null;
  min: number | null;
  max: number | null;
  p25: number | null;
  p75: number | null;
  message?: string;
}

export interface BreakUiComparisonRow {
  techA: string;
  techB: string;
  jobsA: number;
  jobsB: number;
  medianA: number | null;
  medianB: number | null;
}

export interface BreakUiDashboardStats {
  companyName: string;
  contactEmail: string;
  activeJobs: number;
  totalViews: number;
  totalClicks: number;
}

export function normalizeBreakUiDataset(raw: string | null | undefined): BreakUiDatasetKey {
  if (raw === 'worst' || raw === 'empty' || raw === 'one' || raw === 'huge') {
    return raw;
  }
  return 'demo';
}

export const BREAK_UI_JOBS_WORST: BreakUiJob[] = [
  {
    id: 'break-worst-1',
    title:
      'Staff Principal Distributed Systems & Platform Reliability Architect (Kubernetes / Rust / Multi-Region FinTech Core — Kraków / São Paulo / Madrid)',
    company: 'Aleksandra Wiśniewska-Kowalski & Northwind Infrastructure Holdings S.L.U.',
    location: 'Madrid / Híbrido (Comunidad de Madrid & UE Remote)',
    url_source: 'https://portalempleoit.com/job/break-worst-1',
    description_snippet:
      'Contacto técnico directo: bartholomew.fitzgerald@northwind-industries-holdings.example.com — Arquitectura de alta disponibilidad 99.999% con Kubernetes, eBPF, Kafka y PostgreSQL particionado.',
    category: 'Backend & Cloud',
    created_at: new Date(Date.now() - 1000 * 60 * 35).toISOString(),
    salary: '125.000€ - 185.000€',
    salary_min: 125000,
    salary_max: 185000,
    is_featured: true,
  },
  {
    id: 'break-worst-2',
    title: 'QA Engineer',
    company: 'Q',
    location: 'A Coruña',
    url_source: 'https://portalempleoit.com/job/break-worst-2',
    description_snippet: null,
    category: null,
    created_at: new Date(Date.now() - 1000 * 60 * 60 * 24 * 95).toISOString(),
    salary: null,
    salary_min: null,
    salary_max: null,
    is_featured: false,
  },
  {
    id: 'break-worst-3',
    title:
      'Senior Frontend Engineer (React 19 / Next.js App Router / TypeScript / WebAssembly) — Urgente incorporación inmediata',
    company: '株式会社テックイノベーション東京 · España Branch',
    location: 'Barcelona / 100% Remoto Europa (CET ±2h)',
    url_source: 'https://portalempleoit.com/job/break-worst-3',
    description_snippet:
      'Buscamos perfil con experiencia en diseño de sistemas, accesibilidad WCAG 2.1 AA, rendimiento Core Web Vitals (INP < 100ms) y pruebas E2E.',
    category: 'Frontend',
    created_at: new Date(Date.now() - 1000 * 60 * 60 * 5).toISOString(),
    salary: '68.000€ - 92.000€',
    salary_min: 68000,
    salary_max: 92000,
    is_featured: false,
  },
  {
    id: 'break-worst-4',
    title: 'Northwind_MultiRegion_Kubernetes_eBPF_Core_Platform_Architecture_v2',
    company: 'NorthwindSystemsEnterpriseCloudInfrastructureHoldingsInternationalLimited',
    location: 'https://careers.northwind-systems-multiregion-kubernetes-platform.example.com/spain',
    url_source: 'https://portalempleoit.com/job/break-worst-4',
    description_snippet: 'Supercalifragilisticoespialidoso_DistributedConsensusPaxosRaftImplementationWithoutSpacesInToken',
    category: 'Cloud & DevOps',
    created_at: new Date(Date.now() - 1000 * 60 * 60 * 12).toISOString(),
    salary: null,
    salary_min: null,
    salary_max: null,
    is_featured: false,
  },
  {
    id: 'break-worst-5',
    title: 'Senior Full Stack Engineer 👨‍💻‍🔥 (RTL & Multi-Currency Test)',
    company: 'شركة التقنية · Madrid',
    location: 'London / Remoto UK',
    url_source: 'javascript:alert(1)',
    description_snippet: 'Prueba de texto bidireccional RTL/LTR, emoji ZWJ y sanitización de enlaces peligrosos.',
    category: 'Backend',
    created_at: new Date(Date.now() - 1000 * 60 * 60 * 2).toISOString(),
    salary: '£95,000 - £120,000',
    salary_min: 120000,
    salary_max: 95000,
    is_featured: false,
  },
  {
    id: 'break-worst-6',
    title: 'Principal AI Safety Architect (US/EU)',
    company: 'Global Tech Corp — עברית',
    location: 'Remote (USD)',
    url_source: 'https://portalempleoit.com/job/break-worst-6',
    description_snippet: 'Evaluación de ancho y alineación con caracteres hebreos/árabes y divisas no EUR.',
    category: 'Data & AI',
    created_at: new Date(Date.now() - 1000 * 60 * 60 * 18).toISOString(),
    salary: '$140,000 - $180,000',
    salary_min: 140000,
    salary_max: 180000,
    is_featured: false,
  },
];

export const BREAK_UI_JOBS_ONE: BreakUiJob[] = [
  {
    id: 'break-one-1',
    title: 'Backend Developer Node.js / PostgreSQL',
    company: 'Acme Tech Iberia',
    location: 'Valencia',
    url_source: 'https://portalempleoit.com/job/break-one-1',
    description_snippet: 'Desarrollo de APIs REST y microservicios escalables en Node.js y TypeScript.',
    category: 'Backend',
    created_at: new Date(Date.now() - 1000 * 60 * 60 * 2).toISOString(),
    salary: '42.000€ - 52.000€',
    salary_min: 42000,
    salary_max: 52000,
    is_featured: false,
  },
];

export function getBreakUiJobs(key: BreakUiDatasetKey, fallback: BreakUiJob[]): BreakUiJob[] {
  switch (key) {
    case 'worst':
      return BREAK_UI_JOBS_WORST;
    case 'empty':
      return [];
    case 'one':
      return BREAK_UI_JOBS_ONE;
    case 'huge':
      return Array.from({ length: 120 }, (_, i) => ({
        ...BREAK_UI_JOBS_WORST[i % BREAK_UI_JOBS_WORST.length],
        id: `break-huge-${i + 1}`,
      }));
    default:
      return fallback;
  }
}

export function getBreakUiSalary(
  key: BreakUiDatasetKey,
  fallback: BreakUiSalaryData | null
): BreakUiSalaryData | null {
  switch (key) {
    case 'worst':
      return {
        count: 12847,
        average: 94500,
        median: 88000,
        min: 24000,
        max: 210000,
        p25: 62000,
        p75: 132000,
      };
    case 'empty':
      return {
        count: 0,
        average: null,
        median: null,
        min: null,
        max: null,
        p25: null,
        p75: null,
        message: 'No hay suficientes ofertas con salario publicado para esta combinación.',
      };
    case 'one':
      return {
        count: 1,
        average: 45000,
        median: 45000,
        min: 45000,
        max: 45000,
        p25: 45000,
        p75: 45000,
      };
    default:
      return fallback;
  }
}

export const BREAK_UI_COMPARISON: Record<Exclude<BreakUiDatasetKey, 'demo' | 'huge'>, BreakUiComparisonRow> = {
  worst: {
    techA: 'Kubernetes & Multi-Cloud Platform Engineering',
    techB: 'TypeScript / Next.js Full-Stack Architecture',
    jobsA: 1284,
    jobsB: 3912,
    medianA: 78500,
    medianB: 61200,
  },
  empty: {
    techA: 'Erlang',
    techB: 'COBOL',
    jobsA: 0,
    jobsB: 0,
    medianA: null,
    medianB: null,
  },
  one: {
    techA: 'Rust',
    techB: 'Zig',
    jobsA: 1,
    jobsB: 1,
    medianA: 65000,
    medianB: 62000,
  },
};

export const BREAK_UI_DASHBOARD: Record<Exclude<BreakUiDatasetKey, 'demo' | 'huge'>, BreakUiDashboardStats> = {
  worst: {
    companyName: 'Aleksandra Wiśniewska-Kowalski & Northwind Infrastructure Holdings S.L.U.',
    contactEmail: 'bartholomew.fitzgerald@northwind-industries-holdings.example.com',
    activeJobs: 1284,
    totalViews: 194820,
    totalClicks: 18432,
  },
  empty: {
    companyName: 'Nueva Empresa S.L.',
    contactEmail: 'rrhh@nuevaempresa.es',
    activeJobs: 0,
    totalViews: 0,
    totalClicks: 0,
  },
  one: {
    companyName: 'Q',
    contactEmail: 'jo@q.es',
    activeJobs: 1,
    totalViews: 1,
    totalClicks: 1,
  },
};
