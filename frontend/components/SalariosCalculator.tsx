'use client';

import { useState, useEffect } from 'react';
import { useSearchParams, useRouter, usePathname } from 'next/navigation';
import Link from 'next/link';
import AdBanner from '@/components/AdBanner';
import SalaryPercentileBar from '@/components/SalaryPercentileBar';
import { getBreakUiSalary, normalizeBreakUiDataset } from '@/lib/breakUiFixtures';

const TECH_OPTIONS = [
  { value: '', label: 'Todas las tecnologías' },
  { value: 'react', label: 'React' },
  { value: 'node', label: 'Node.js' },
  { value: 'python', label: 'Python' },
  { value: 'java', label: 'Java' },
  { value: 'typescript', label: 'TypeScript' },
  { value: 'aws', label: 'AWS / Cloud' },
  { value: 'docker', label: 'Docker / DevOps' },
  { value: 'flutter', label: 'Flutter / Mobile' },
  { value: 'csharp', label: 'C# / .NET' },
  { value: 'php', label: 'PHP' },
  { value: 'sql', label: 'SQL / Data' },
];

const LOCATION_OPTIONS = [
  { value: '', label: 'Toda España' },
  { value: 'remoto', label: 'Remoto' },
  { value: 'madrid', label: 'Madrid' },
  { value: 'barcelona', label: 'Barcelona' },
  { value: 'valencia', label: 'Valencia' },
  { value: 'bilbao', label: 'Bilbao' },
  { value: 'sevilla', label: 'Sevilla' },
];

const EXPERIENCE_OPTIONS = [
  { value: '', label: 'Todos los niveles' },
  { value: 'junior', label: 'Junior (0–2 años)' },
  { value: 'senior', label: 'Senior (5+ años)' },
];

interface SalaryData {
  count: number;
  average: number | null;
  median: number | null;
  min: number | null;
  max: number | null;
  p25: number | null;
  p75: number | null;
  message?: string;
}

interface SalariosCalculatorProps {
  initialData: SalaryData | null;
  initialParams: {
    tech: string;
    location: string;
    experience: string;
  };
}

function formatEur(val: number | null): string {
  if (val === null) return 'N/D';
  return `${val.toLocaleString('es-ES')}€`;
}

export default function SalariosCalculator({ initialData, initialParams }: SalariosCalculatorProps) {
  const searchParams = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();

  const [tech, setTech] = useState(initialParams.tech);
  const [location, setLocation] = useState(initialParams.location);
  const [experience, setExperience] = useState(initialParams.experience);
  const [currentSalary, setCurrentSalary] = useState('');
  const [data, setData] = useState<SalaryData | null>(initialData);
  const [loading, setLoading] = useState(false);
  const [queried, setQueried] = useState(true); // Siempre activo al iniciar con datos pre-cargados
  const [copiedShare, setCopiedShare] = useState(false);

  const techLabel = TECH_OPTIONS.find(t => t.value === tech)?.label || 'IT';
  const locLabel = LOCATION_OPTIONS.find(l => l.value === location)?.label || 'España';
  const expLabel = EXPERIENCE_OPTIONS.find(e => e.value === experience)?.label || '';

  // Efecto para responder a cambios en los parámetros de la URL (por ejemplo, desde enlaces externos o navegador)
  useEffect(() => {
    if (process.env.NODE_ENV === 'development' && searchParams.get('debug') === 'break-ui') {
      const breakKey = normalizeBreakUiDataset(searchParams.get('data'));
      if (breakKey !== 'demo') {
        setData(getBreakUiSalary(breakKey, initialData));
        return;
      }
    }

    const pTech = searchParams.get('tech') || '';
    const pLoc = searchParams.get('location') || '';
    const pExp = searchParams.get('experience') || '';

    setTech(pTech);
    setLocation(pLoc);
    setExperience(pExp);

    if (pTech || pLoc || pExp) {
      triggerCalculate(pTech, pLoc, pExp);
    } else {
      setData(initialData);
    }
  }, [searchParams, initialData]);

  async function triggerCalculate(t: string, l: string, e: string) {
    setLoading(true);
    setQueried(true);
    try {
      const params = new URLSearchParams();
      if (t) params.set('tech', t);
      if (l) params.set('location', l);
      if (e) params.set('experience', e);
      const res = await fetch(`/api/salarios?${params.toString()}`);
      const json = await res.json();
      setData(json);
    } catch {
      setData(null);
    } finally {
      setLoading(false);
    }
  }

  async function calculate() {
    const params = new URLSearchParams();
    if (tech) params.set('tech', tech);
    if (location) params.set('location', location);
    if (experience) params.set('experience', experience);
    router.push(`${pathname}?${params.toString()}`, { scroll: false });
    await triggerCalculate(tech, location, experience);
  }

  const rangePercent = data?.min && data?.max && data?.average
    ? Math.round(((data.average - data.min) / (data.max - data.min)) * 100)
    : 50;

  return (
    <div className="ledger-card p-6 md:p-8 space-y-6">
      <h2 className="text-[20px] font-medium tracking-[-0.02em] text-[var(--text-primary)] m-0">
        Personaliza tu consulta salarial
      </h2>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div>
          <label htmlFor="sal-tech" className="block text-[14px] font-medium text-[var(--text-primary)] mb-1.5">Tecnología</label>
          <select
            id="sal-tech"
            value={tech}
            onChange={e => setTech(e.target.value)}
            className="w-full min-h-[48px] px-3 py-2 rounded-[var(--r-md)] border border-[var(--border-strong)] text-[16px] text-[var(--text-primary)] bg-[var(--bg-surface)] focus:border-[var(--accent-primary)] outline-none cursor-pointer"
          >
            {TECH_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </div>
        <div>
          <label htmlFor="sal-location" className="block text-[14px] font-medium text-[var(--text-primary)] mb-1.5">Ubicación</label>
          <select
            id="sal-location"
            value={location}
            onChange={e => setLocation(e.target.value)}
            className="w-full min-h-[48px] px-3 py-2 rounded-[var(--r-md)] border border-[var(--border-strong)] text-[16px] text-[var(--text-primary)] bg-[var(--bg-surface)] focus:border-[var(--accent-primary)] outline-none cursor-pointer"
          >
            {LOCATION_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </div>
        <div>
          <label htmlFor="sal-experience" className="block text-[14px] font-medium text-[var(--text-primary)] mb-1.5">Experiencia</label>
          <select
            id="sal-experience"
            value={experience}
            onChange={e => setExperience(e.target.value)}
            className="w-full min-h-[48px] px-3 py-2 rounded-[var(--r-md)] border border-[var(--border-strong)] text-[16px] text-[var(--text-primary)] bg-[var(--bg-surface)] focus:border-[var(--accent-primary)] outline-none cursor-pointer"
          >
            {EXPERIENCE_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </div>
      </div>

      {/* Comparativa salarial — ¿Cuánto cobro vs. cuánto debería? */}
      <div className="bg-[var(--bg-canvas)] border border-[var(--border-subtle)] rounded-[var(--r-md)] p-4">
        <label htmlFor="sal-current" className="block text-[14px] font-medium text-[var(--text-primary)] mb-2">
          Tu salario bruto actual <span className="text-[var(--text-muted)] font-normal">(opcional)</span>
        </label>
        <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
          <input
            id="sal-current"
            type="number"
            min="10000"
            max="300000"
            step="1000"
            placeholder="Ej: 38000"
            value={currentSalary}
            onChange={e => setCurrentSalary(e.target.value)}
            className="flex-1 min-h-[48px] px-3.5 py-2 rounded-[var(--r-md)] border border-[var(--border-strong)] text-[16px] font-mono tabular-nums text-[var(--text-primary)] bg-[var(--bg-surface)] focus:border-[var(--accent-primary)] outline-none"
          />
          <span className="font-mono text-[14px] text-[var(--text-secondary)] shrink-0">€ brutos/año</span>
        </div>
        {currentSalary.trim() !== '' && (() => {
          const val = Number(currentSalary);
          if (Number.isNaN(val) || val < 10000 || val > 300000) {
            return (
              <p role="alert" className="text-[13px] text-[var(--status-danger)] font-medium mt-1.5 mb-0">
                Introduce un salario bruto anual realista entre 10.000 € y 300.000 € para comparar con el mercado.
              </p>
            );
          }
          return null;
        })()}
        <p className="text-[13px] text-[var(--text-muted)] mt-1.5 mb-0">
          Comparamos tu retribución actual con la media de mercado para tu perfil.
        </p>
      </div>

      <button
        id="sal-calculate-btn"
        onClick={calculate}
        disabled={loading}
        className="btn-primary w-full min-h-[48px] disabled:opacity-60"
      >
        {loading ? 'Calculando...' : 'Calcular salario →'}
      </button>

      {/* Resultados */}
      {queried && (
        <div className="pt-2">
          {loading ? (
            <div className="flex flex-col items-center justify-center py-14 gap-3">
              <div className="w-8 h-8 border-2 border-[var(--border-strong)] border-t-[var(--accent-primary)] rounded-full animate-spin" />
              <p className="text-[var(--text-muted)] font-mono text-[14px]">Calculando percentiles...</p>
            </div>
          ) : !data || data.count === 0 ? (
            <div className="text-center py-12 bg-[var(--bg-canvas)] rounded-[var(--r-lg)] border border-[var(--border-subtle)] px-6">
              <p className="text-[16px] text-[var(--text-primary)] font-medium m-0">
                {data?.message || 'No hay suficientes datos para este filtro.'}
              </p>
              <p className="text-[14px] text-[var(--text-muted)] mt-2 mb-0">
                Prueba una tecnología diferente o amplía los filtros.
              </p>
            </div>
          ) : (
            <div className="space-y-6">
              {/* Ficha estadística principal */}
              <div className="bg-[var(--bg-canvas)] border border-[var(--border-subtle)] rounded-[var(--r-lg)] p-6 md:p-8 space-y-6">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 items-end pb-5 border-b border-[var(--border-subtle)]">
                  <div>
                    <span className="block font-mono text-[13px] text-[var(--text-muted)] mb-1">
                      Salario medio · {techLabel}{expLabel ? ` (${expLabel})` : ''} · {locLabel}
                    </span>
                    <p className="font-mono tabular-nums text-[length:var(--t-stat)] font-medium text-[var(--text-primary)] leading-none m-0">
                      {formatEur(data.average)}
                    </p>
                    <span className="block font-mono tabular-nums text-[13px] text-[var(--text-secondary)] mt-2">
                      Bruto anual estimado · Muestra: {data.count.toLocaleString('es-ES')} {data.count === 1 ? 'oferta' : 'ofertas'}
                    </span>
                  </div>
                  <div className="sm:text-right">
                    <span className="block font-mono text-[13px] text-[var(--text-muted)] mb-1">
                      Mediana (P50)
                    </span>
                    <p className="font-mono tabular-nums text-[28px] font-medium text-[var(--status-emerald)] leading-none m-0">
                      {formatEur(data.median)}
                    </p>
                  </div>
                </div>

                {data.p25 && data.median && data.p75 && (() => {
                  const parsedCurrent = currentSalary.trim() ? Number(currentSalary) : NaN;
                  const validCurrent = !Number.isNaN(parsedCurrent) && parsedCurrent >= 10000 && parsedCurrent <= 300000 ? Math.round(parsedCurrent) : null;
                  return (
                    <SalaryPercentileBar
                      p25={data.p25}
                      p50={data.median}
                      p75={data.p75}
                      min={data.min ?? undefined}
                      max={data.max ?? undefined}
                      jobSalary={validCurrent}
                    />
                  );
                })()}

                {/* Botones de Compartir */}
                <div className="pt-4 border-t border-[var(--border-subtle)] flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    onClick={async () => {
                      const url = `${window.location.origin}/salarios?tech=${tech}&location=${location}&experience=${experience}`;
                      const shareText = `El salario medio para ${techLabel}${expLabel ? ` ${expLabel}` : ''} en ${locLabel} es de ${formatEur(data.average)} según Portal Trabajo IT.`;
                      if (navigator.share) {
                        try {
                          await navigator.share({
                            title: 'Calculadora de Salarios IT',
                            text: shareText,
                            url: url,
                          });
                        } catch (e) {}
                      } else {
                        try {
                          await navigator.clipboard.writeText(url);
                          setCopiedShare(true);
                          setTimeout(() => setCopiedShare(false), 2000);
                        } catch (e) {}
                      }
                    }}
                    className="btn-secondary min-h-[44px] text-[14px]"
                  >
                    {copiedShare ? 'Enlace copiado' : 'Compartir resultado'}
                  </button>

                  <a
                    href={`https://wa.me/?text=${encodeURIComponent(`El salario medio para ${techLabel}${expLabel ? ` ${expLabel}` : ''} en ${locLabel} es de ${formatEur(data.average)}. ${typeof window !== 'undefined' ? window.location.origin : ''}/salarios?tech=${tech}&location=${location}&experience=${experience}`)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="btn-secondary min-h-[44px] text-[14px]"
                  >
                    WhatsApp
                  </a>

                  <a
                    href={`https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(`${typeof window !== 'undefined' ? window.location.origin : ''}/salarios?tech=${tech}&location=${location}&experience=${experience}`)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="btn-secondary min-h-[44px] text-[14px]"
                  >
                    LinkedIn
                  </a>
                </div>
              </div>

              {/* Grid 2x2 de percentiles (1 borde, >=13px) */}
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                {[
                  { label: 'Percentil 25', value: data.p25, desc: 'Entrada / Junior' },
                  { label: 'Mediana (P50)', value: data.median, desc: 'Referencia mercado' },
                  { label: 'Percentil 75', value: data.p75, desc: 'Senior / Lead' },
                  { label: 'Máximo detectado', value: data.max, desc: 'Techo salarial' },
                ].map(card => (
                  <div key={card.label} className="bg-[var(--bg-surface)] rounded-[var(--r-md)] p-4 border border-[var(--border-subtle)]">
                    <p className="font-mono text-[13px] text-[var(--text-muted)] m-0">{card.label}</p>
                    <p className="font-mono tabular-nums text-[20px] font-medium text-[var(--text-primary)] mt-1 mb-0.5">
                      {formatEur(card.value)}
                    </p>
                    <p className="text-[13px] text-[var(--text-secondary)] m-0">{card.desc}</p>
                  </div>
                ))}
              </div>

              {/* Comparativa cuánto cobro vs cuánto debería */}
              {currentSalary && data?.average && (() => {
                const current = Number(currentSalary);
                if (Number.isNaN(current) || current < 10000 || current > 300000) return null;
                const market = data.average;
                const diff = market - current;
                const pct = Math.round((diff / market) * 100);
                const isUnder = diff > 0;
                const currentBar = Math.min(100, Math.round((current / Math.max(current, market)) * 100));
                const marketBar = Math.min(100, Math.round((market / Math.max(current, market)) * 100));
                return (
                  <div className={`rounded-[var(--r-lg)] p-6 border ${isUnder ? 'bg-[var(--status-danger-tint)] border-[var(--status-danger)]/30' : 'bg-[var(--status-emerald-tint)] border-[var(--status-emerald)]/30'}`}>
                    <h3 className={`font-medium text-[17px] mb-1 m-0 ${isUnder ? 'text-[var(--status-danger)]' : 'text-[var(--status-emerald)]'}`}>
                      {isUnder ? `Por debajo de mercado (${Math.abs(pct)}%)` : `Por encima de la media (+${Math.abs(pct)}%)`}
                    </h3>
                    <p className="text-[14px] text-[var(--text-primary)] mb-4 m-0">
                      {isUnder
                        ? `Tu salario actual (${current.toLocaleString('es-ES')}€) está ${Math.abs(diff).toLocaleString('es-ES')}€ por debajo de la media de mercado (${market.toLocaleString('es-ES')}€).`
                        : `Tu salario actual (${current.toLocaleString('es-ES')}€) supera la media de mercado (${market.toLocaleString('es-ES')}€).`
                      }
                    </p>
                    <div className="space-y-3 font-mono tabular-nums text-[13px]">
                      <div>
                        <div className="flex justify-between mb-1">
                          <span className="text-[var(--text-secondary)]">Tu salario actual</span>
                          <span className="font-medium text-[var(--text-primary)]">{current.toLocaleString('es-ES')}€</span>
                        </div>
                        <div className="h-2.5 bg-[var(--bg-surface)] rounded-[var(--r-sm)] overflow-hidden border border-[var(--border-subtle)]">
                          <div className="h-full bg-[var(--text-secondary)]" style={{ width: `${currentBar}%` }} />
                        </div>
                      </div>
                      <div>
                        <div className="flex justify-between mb-1">
                          <span className="text-[var(--text-secondary)]">Media del mercado</span>
                          <span className="font-medium text-[var(--text-primary)]">{market.toLocaleString('es-ES')}€</span>
                        </div>
                        <div className="h-2.5 bg-[var(--bg-surface)] rounded-[var(--r-sm)] overflow-hidden border border-[var(--border-subtle)]">
                          <div className={`h-full ${isUnder ? 'bg-[var(--status-danger)]' : 'bg-[var(--status-emerald)]'}`} style={{ width: `${marketBar}%` }} />
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })()}

              {/* Recurso formativo integrado */}
              <div className="relative bg-[var(--bg-canvas)] border border-[var(--border-featured)] rounded-[var(--r-lg)] p-5 pl-6 flex flex-col md:flex-row items-start md:items-center justify-between gap-4 overflow-hidden">
                <span aria-hidden="true" className="absolute inset-y-0 left-0 w-[3px] bg-[var(--status-amber)]" />
                <div className="flex-1">
                  <span className="font-mono text-[13px] text-[var(--status-amber)] block mb-1">Patrocinado · Formación</span>
                  <h3 className="font-medium text-[var(--text-primary)] text-[16px] mb-1 m-0">¿Quieres acercarte al percentil P75?</h3>
                  <p className="text-[14px] text-[var(--text-secondary)] m-0">
                    Los perfiles senior con certificaciones cloud obtienen bandas salariales superiores.
                  </p>
                </div>
                <a
                  href="https://trk.udemy.com/9VMAEj"
                  target="_blank"
                  rel="noopener noreferrer sponsored"
                  className="btn-secondary shrink-0 text-[14px]"
                >
                  Ver cursos →
                </a>
              </div>

              <p className="text-center text-[13px] text-[var(--text-muted)] m-0">
                * Datos calculados a partir de las ofertas publicadas en{' '}
                <Link href="/" className="text-[var(--accent-primary)] hover:underline">Portal Trabajo IT</Link>{' '}
                con salario visible.
              </p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
