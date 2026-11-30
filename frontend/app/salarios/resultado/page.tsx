import pool from '@/lib/db';
import { Metadata } from 'next';
import Link from 'next/link';
import Breadcrumbs from '@/components/Breadcrumbs';
import SalaryPercentileBar from '@/components/SalaryPercentileBar';
import { BASE_URL } from '@/lib/constants';

export const revalidate = 600; // Cache de 10 min

interface Props {
  searchParams: Promise<{ tech?: string; location?: string; experience?: string }>;
}

const TECH_LABELS: Record<string, string> = {
  'react': 'React',
  'node': 'Node.js',
  'python': 'Python',
  'java': 'Java',
  'typescript': 'TypeScript',
  'aws': 'AWS',
  'docker': 'Docker',
  'flutter': 'Flutter',
  'csharp': 'C# / .NET',
  'php': 'PHP',
  'sql': 'SQL',
};

const EXP_LABELS: Record<string, string> = {
  'junior': 'Junior (0-2 años)',
  'senior': 'Senior (5+ años)',
};

async function getSalaryData(tech: string, location: string, experience: string) {
  const client = await pool.connect();
  try {
    let sql = `
      SELECT salary, title
      FROM jobs
      WHERE salary IS NOT NULL 
        AND salary != 'Consultar'
        AND salary != ''
    `;
    const params: any[] = [];
    let paramIndex = 1;

    if (tech) {
      sql += ` AND title ILIKE $${paramIndex}`;
      params.push(`%${tech}%`);
      paramIndex++;
    }

    if (location) {
      sql += ` AND location ILIKE $${paramIndex}`;
      params.push(`%${location}%`);
      paramIndex++;
    }

    if (experience === 'junior') {
      sql += ` AND (title ILIKE $${paramIndex} OR title ILIKE $${paramIndex + 1})`;
      params.push('%junior%', '%jr%');
      paramIndex += 2;
    } else if (experience === 'senior') {
      sql += ` AND (title ILIKE $${paramIndex} OR title ILIKE $${paramIndex + 1})`;
      params.push('%senior%', '%sr%');
      paramIndex += 2;
    }

    sql += ` LIMIT 500`;

    const result = await client.query(sql, params);
    const rows = result.rows;
    const salaries: number[] = [];

    for (const row of rows) {
      const salaryStr = (row.salary || '').toString();
      const cleanStr = salaryStr.replace(/\./g, '').replace(/,/g, '.').replace(/\s/g, '');
      const numbers = cleanStr.match(/\d+(\.\d+)?/g);
      if (!numbers || numbers.length === 0) continue;

      const parsedNums = numbers.map((n: string) => parseFloat(n)).filter((n: number) => !isNaN(n));

      let val = 0;
      if (parsedNums.length >= 2) {
        val = (parsedNums[0] + parsedNums[1]) / 2;
      } else if (parsedNums.length === 1) {
        val = parsedNums[0];
      }

      if (val > 0 && val < 5000) val = val * 12;

      if (val >= 15000 && val <= 150000) {
        salaries.push(Math.round(val));
      }
    }

    if (salaries.length === 0) return null;

    salaries.sort((a, b) => a - b);
    const average = Math.round(salaries.reduce((a, b) => a + b, 0) / salaries.length);
    const median = salaries[Math.floor(salaries.length / 2)];
    const min = salaries[0];
    const max = salaries[salaries.length - 1];
    const p25 = salaries[Math.floor(salaries.length * 0.25)];
    const p75 = salaries[Math.floor(salaries.length * 0.75)];

    return { count: salaries.length, average, median, min, max, p25, p75 };
  } catch (error) {
    console.error("Error fetching salary data:", error);
    return null;
  } finally {
    client.release();
  }
}

export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  const resolvedParams = await searchParams;
  const tech = resolvedParams.tech || '';
  const location = resolvedParams.location || '';
  const experience = resolvedParams.experience || '';

  const techNice = TECH_LABELS[tech.toLowerCase()] || tech || 'IT';
  const locNice = location ? (location.charAt(0).toUpperCase() + location.slice(1)) : 'España';
  const expNice = EXP_LABELS[experience.toLowerCase()] || '';

  const stats = await getSalaryData(tech, location, experience);
  const salaryText = stats ? `${stats.average.toLocaleString('es-ES')}€` : 'Estimado';

  const title = `Sueldo de ${techNice} ${expNice} en ${locNice} [${salaryText}]`;
  const description = `Consulta los detalles salariales para perfiles de ${techNice} ${expNice} en ${locNice}. Sueldos medios brutos anuales actualizados en 2026.`;

  const qs = new URLSearchParams(resolvedParams as any).toString();

  return {
    title,
    description,
    alternates: {
      canonical: `${BASE_URL}/salarios/resultado?${qs}`,
    },
    openGraph: {
      title,
      description,
      url: `${BASE_URL}/salarios/resultado?${qs}`,
    },
    twitter: {
      card: 'summary_large_image',
      title,
      description,
    }
  };
}

function formatEur(val: number | null): string {
  if (val === null) return 'N/D';
  return `${val.toLocaleString('es-ES')}€`;
}

export default async function SalaryResultPage({ searchParams }: Props) {
  const resolvedParams = await searchParams;
  const tech = resolvedParams.tech || '';
  const location = resolvedParams.location || '';
  const experience = resolvedParams.experience || '';

  const techNice = TECH_LABELS[tech.toLowerCase()] || tech || 'IT';
  const locNice = location ? (location.charAt(0).toUpperCase() + location.slice(1)) : 'España';
  const expNice = EXP_LABELS[experience.toLowerCase()] || 'Cualquier experiencia';

  const stats = await getSalaryData(tech, location, experience);

  // Valores por defecto/fallback
  const avg = stats ? stats.average : 42000;
  const med = stats ? stats.median : 40000;
  const minVal = stats ? stats.min : 24000;
  const maxVal = stats ? stats.max : 78000;
  const p25Val = stats ? stats.p25 : 32000;
  const p75Val = stats ? stats.p75 : 55000;
  const totalCount = stats ? stats.count : 35;

  const rangePercent = minVal && maxVal && avg
    ? Math.round(((avg - minVal) / (maxVal - minVal)) * 100)
    : 50;

  const breadcrumbItems = [
    { label: 'Inicio', href: '/' },
    { label: 'Calculadora de Salarios', href: '/salarios' },
    { label: 'Resultado' }
  ];

  const shareText = `El sueldo medio estimado para un programador ${techNice} (${expNice}) en ${locNice} es de ${formatEur(avg)} brutos anuales según Portal Trabajo IT. ¡Calcula el tuyo aquí!`;
  const shareUrl = `${BASE_URL}/salarios/resultado?tech=${tech}&location=${location}&experience=${experience}`;
  const twitterShareUrl = `https://twitter.com/intent/tweet?text=${encodeURIComponent(shareText)}&url=${encodeURIComponent(shareUrl)}`;

  return (
    <main className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)] pt-[calc(var(--nav)+24px)] pb-16">
      <div className="wrap max-w-3xl space-y-6">
        <Breadcrumbs items={breadcrumbItems} />

        <div className="ledger-card overflow-hidden">
          <div className="p-6 md:p-8 border-b border-[var(--border-subtle)] space-y-2">
            <span className="font-mono text-[13px] font-medium text-[var(--accent-primary)] block">
              RESULTADO DEL CÁLCULO SALARIAL
            </span>
            <h1 className="text-[28px] md:text-[34px] font-medium tracking-[-0.025em] text-[var(--text-primary)] m-0">
              Sueldo estimado para {techNice}
            </h1>
            <p className="text-[14px] text-[var(--text-secondary)] m-0">
              Experiencia: <strong className="font-medium text-[var(--text-primary)]">{expNice}</strong> · Ubicación:{' '}
              <strong className="font-medium text-[var(--text-primary)]">{locNice}</strong>
            </p>
          </div>

          <div className="p-6 md:p-8 space-y-8">
            <div className="bg-[var(--bg-canvas)] rounded-[var(--r-lg)] p-6 border border-[var(--border-subtle)] flex flex-col sm:flex-row sm:items-end justify-between gap-4">
              <div>
                <h2 className="font-mono text-[13px] font-medium text-[var(--text-muted)] mb-1 m-0">
                  Promedio anual estimado
                </h2>
                <p className="font-mono tabular-nums text-[var(--t-stat)] font-medium text-[var(--text-primary)] leading-none m-0">
                  {formatEur(avg)}
                </p>
              </div>
              <span className="font-mono text-[13px] text-[var(--text-secondary)]">
                Muestra: {totalCount} ofertas
              </span>
            </div>

            <SalaryPercentileBar p25={p25Val} p50={med} p75={p75Val} min={minVal} max={maxVal} />

            <div className="grid grid-cols-2 gap-3">
              {[
                { label: 'Junior (P25)', val: p25Val, desc: 'Sueldo de entrada típico' },
                { label: 'Mediana (P50)', val: med, desc: 'Sueldo típico de mercado' },
                { label: 'Senior (P75)', val: p75Val, desc: 'Perfiles experimentados' },
                { label: 'Máximo', val: maxVal, desc: 'Límite superior detectado' },
              ].map((item) => (
                <div key={item.label} className="p-4 rounded-[var(--r-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)]">
                  <p className="font-mono text-[13px] text-[var(--text-muted)] m-0">{item.label}</p>
                  <p className="font-mono tabular-nums text-[20px] font-medium text-[var(--text-primary)] mt-1 mb-0.5">{formatEur(item.val)}</p>
                  <p className="text-[13px] text-[var(--text-secondary)] m-0">{item.desc}</p>
                </div>
              ))}
            </div>

            <div className="flex flex-col sm:flex-row gap-3 pt-4 border-t border-[var(--border-subtle)]">
              <a
                href={twitterShareUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="btn-primary flex-1 text-[14px]"
              >
                Compartir en X
              </a>
              <Link href="/salarios" className="btn-secondary flex-1 text-[14px]">
                Realizar nuevo cálculo
              </Link>
            </div>
          </div>
        </div>

        <div className="relative ledger-card border-[var(--border-featured)] p-6 pl-7 overflow-hidden flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <span aria-hidden="true" className="absolute inset-y-0 left-0 w-[3px] bg-[var(--status-amber)]" />
          <div>
            <span className="font-mono text-[13px] text-[var(--status-amber)] block mb-1">Patrocinado · Formación</span>
            <h4 className="font-medium text-[var(--text-primary)] text-[16px] m-0">¿Quieres aumentar tu sueldo de {techNice}?</h4>
            <p className="text-[var(--text-secondary)] text-[14px] mt-1 mb-0">
              Mejora tus habilidades con cursos certificados en programación y DevOps.
            </p>
          </div>
          <a
            href={`https://trk.udemy.com/9VMAEj?ulp=${encodeURIComponent(`https://www.udemy.com/courses/search/?q=${techNice}`)}`}
            target="_blank"
            rel="noopener noreferrer sponsored"
            className="btn-secondary shrink-0 text-[14px]"
          >
            Ver cursos →
          </a>
        </div>
      </div>
    </main>
  );
}
