'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import type { CcaaStat } from '@/lib/ccaaPure';
import { SALARY_TECH_OPTIONS } from '@/lib/salariosOptions';
import { slugify } from '@/lib/slug';

const REGION_SALARY_CITY_MAP: Record<string, string> = {
  Madrid: 'madrid',
  Cataluña: 'barcelona',
  'Comunidad Valenciana': 'valencia',
  Andalucía: 'malaga',
  'País Vasco': 'bilbao',
  Aragón: 'zaragoza',
  Galicia: 'coruna',
  Remoto: 'remoto',
};

type MapMetricMode = 'count' | 'salary';

interface RegionTile {
  name: string;
  code: string;
  col: number; // 1..6 grid coordinates approximating Spain's geography
  row: number; // 1..5
  href: string;
}

const SPAIN_GRID_TILES: RegionTile[] = [
  { name: 'Galicia', code: 'GA', col: 1, row: 1, href: '/trabajos/informatica-tecnologia-en-galicia' },
  { name: 'Asturias', code: 'AS', col: 2, row: 1, href: '/trabajos/informatica-tecnologia-en-asturias' },
  { name: 'Cantabria', code: 'CB', col: 3, row: 1, href: '/trabajos/informatica-tecnologia-en-cantabria' },
  { name: 'País Vasco', code: 'PV', col: 4, row: 1, href: '/trabajos/informatica-tecnologia-en-pais-vasco' },
  { name: 'Navarra', code: 'NC', col: 5, row: 1, href: '/trabajos/informatica-tecnologia-en-navarra' },
  { name: 'Cataluña', code: 'CT', col: 6, row: 1, href: '/trabajo-barcelona' },

  { name: 'Castilla y León', code: 'CL', col: 2, row: 2, href: '/trabajos/informatica-tecnologia-en-castilla-y-leon' },
  { name: 'La Rioja', code: 'RI', col: 4, row: 2, href: '/trabajos/informatica-tecnologia-en-la-rioja' },
  { name: 'Aragón', code: 'AR', col: 5, row: 2, href: '/trabajo-zaragoza' },

  { name: 'Extremadura', code: 'EX', col: 1, row: 3, href: '/trabajos/informatica-tecnologia-en-extremadura' },
  { name: 'Madrid', code: 'MD', col: 3, row: 3, href: '/trabajo-madrid' },
  { name: 'Castilla-La Mancha', code: 'CM', col: 4, row: 3, href: '/trabajos/informatica-tecnologia-en-castilla-la-mancha' },
  { name: 'Comunidad Valenciana', code: 'VC', col: 5, row: 3, href: '/trabajo-valencia' },
  { name: 'Islas Baleares', code: 'IB', col: 6, row: 3, href: '/trabajos/informatica-tecnologia-en-islas-baleares' },

  { name: 'Andalucía', code: 'AN', col: 3, row: 4, href: '/trabajo-malaga' },
  { name: 'Murcia', code: 'MC', col: 5, row: 4, href: '/trabajos/informatica-tecnologia-en-murcia' },

  { name: 'Islas Canarias', code: 'CN', col: 1, row: 5, href: '/trabajos/informatica-tecnologia-en-islas-canarias' },
  { name: 'Remoto', code: 'RM', col: 3, row: 5, href: '/trabajo-remoto' },
  { name: 'Nacional / Multi-sede', code: 'ES', col: 5, row: 5, href: '/ofertas' },
];

function getHeatColors(ratio: number, isSelected: boolean): string {
  if (isSelected) {
    return 'fill-[var(--accent-primary)] stroke-[var(--text-primary)]';
  }
  if (ratio >= 0.55) {
    return 'fill-[#1d4ed8]/85 stroke-[#1e40af] dark:fill-[#2563eb]/85 dark:stroke-[#60a5fa]';
  }
  if (ratio >= 0.25) {
    return 'fill-[#059669]/70 stroke-[#047857] dark:fill-[#10b981]/65 dark:stroke-[#34d399]';
  }
  if (ratio > 0) {
    return 'fill-[#0ea5e9]/35 stroke-[#0284c7]/60 dark:fill-[#38bdf8]/25 dark:stroke-[#38bdf8]/50';
  }
  return 'fill-[var(--bg-subtle)] stroke-[var(--border-subtle)]';
}

export default function SpainEmploymentMap({
  initialStats,
}: {
  initialStats: CcaaStat[];
}) {
  const [stats, setStats] = useState<CcaaStat[]>(initialStats);
  const [mode, setMode] = useState<MapMetricMode>('count');
  const [selectedTech, setSelectedTech] = useState<string>('');
  const [selectedRegion, setSelectedRegion] = useState<string>(initialStats[0]?.name || 'Madrid');
  const [loading, setLoading] = useState(false);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    const sp = new URLSearchParams(window.location.search);
    const t = (sp.get('tech') || '').trim().toLowerCase();
    if (t && SALARY_TECH_OPTIONS.some((opt) => opt.value === t)) {
      void handleTechChange(t, false);
    }
    return () => abortRef.current?.abort();
  }, []);

  const statsMap = useMemo(() => {
    const m = new Map<string, CcaaStat>();
    for (const s of stats) m.set(s.name, s);
    return m;
  }, [stats]);

  const maxCount = useMemo(() => Math.max(1, ...stats.map((s) => s.count)), [stats]);
  const maxSalary = useMemo(
    () => Math.max(1, ...stats.map((s) => s.medianSalary || s.averageSalary || 0)),
    [stats]
  );

  const handleTechChange = async (tech: string, syncUrl = true) => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setSelectedTech(tech);
    setFetchError(null);
    setLoading(true);
    if (syncUrl && typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      if (tech) url.searchParams.set('tech', tech);
      else url.searchParams.delete('tech');
      window.history.replaceState({}, '', url.toString());
    }
    try {
      const qs = tech ? `?tech=${encodeURIComponent(tech)}` : '';
      const res = await fetch(`/api/stats/ccaa${qs}`, { signal: controller.signal });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = await res.json();
      if (!controller.signal.aborted && Array.isArray(json.stats)) {
        setStats(json.stats);
      }
    } catch (err) {
      if ((err as { name?: string })?.name === 'AbortError') return;
      setFetchError('No se pudieron actualizar las métricas regionales. Inténtalo de nuevo.');
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  };

  const activeStat = statsMap.get(selectedRegion) || stats[0];
  const activeTile = SPAIN_GRID_TILES.find((t) => t.name === (activeStat?.name || selectedRegion));
  const mappedCitySlug = activeStat ? REGION_SALARY_CITY_MAP[activeStat.name] : undefined;
  const salaryLink = selectedTech
    ? mappedCitySlug
      ? `/salarios/${selectedTech}/${mappedCitySlug}`
      : `/salarios/${selectedTech}`
    : '/salarios';

  return (
    <section className="ledger-card p-6 md:p-8 space-y-5" aria-label="Mapa interactivo del empleo IT en España">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--border-subtle)] pb-4">
        <div>
          <h2 className="text-[20px] font-medium tracking-[-0.02em] text-[var(--text-primary)] m-0">
            Mapa interactivo por comunidad autónoma
          </h2>
          <p className="text-[14px] text-[var(--text-secondary)] mt-1 mb-0">
            Selecciona una comunidad para consultar su volumen de ofertas, salario y enlace directo.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-[var(--r-sm)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-0.5">
            <button
              type="button"
              onClick={() => setMode('count')}
              aria-pressed={mode === 'count'}
              className={`px-3 py-1.5 text-[12px] font-medium rounded-[var(--r-sm)] transition-colors ${
                mode === 'count'
                  ? 'bg-[var(--accent-primary)] text-[var(--accent-ink)]'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              Vacantes
            </button>
            <button
              type="button"
              onClick={() => setMode('salary')}
              aria-pressed={mode === 'salary'}
              className={`px-3 py-1.5 text-[12px] font-medium rounded-[var(--r-sm)] transition-colors ${
                mode === 'salary'
                  ? 'bg-[var(--status-emerald)] text-[var(--accent-ink)]'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              Salario
            </button>
          </div>

          <label htmlFor="ccaa-tech-filter" className="sr-only">
            Filtrar mapa por tecnología
          </label>
          <select
            id="ccaa-tech-filter"
            value={selectedTech}
            onChange={(e) => handleTechChange(e.target.value)}
            disabled={loading}
            className="px-3 py-1.5 text-[13px] rounded-[var(--r-sm)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-primary)]"
          >
            <option value="">Todas las tecnologías</option>
            {SALARY_TECH_OPTIONS.filter((t) => Boolean(t.value)).map((t) => (
              <option key={t.value} value={t.value}>
                {t.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {fetchError && (
        <div role="alert" className="p-3 rounded-[var(--r-md)] bg-[var(--status-danger-tint)] border border-[var(--border-subtle)] text-[13px] text-[var(--status-danger)] flex flex-wrap items-center justify-between gap-2">
          <span>{fetchError}</span>
          <button
            type="button"
            onClick={() => void handleTechChange(selectedTech)}
            className="font-mono text-[12px] underline cursor-pointer"
          >
            Reintentar
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
        {/* SVG Cartograma Geográfico de España */}
        <div className="lg:col-span-7">
          <svg
            viewBox="0 0 620 470"
            className="w-full h-auto select-none"
            role="img"
            aria-label="Cartograma interactivo de España con comunidades autónomas"
          >
            {SPAIN_GRID_TILES.map((tile) => {
              const s = statsMap.get(tile.name);
              const count = s?.count ?? 0;
              const sal = s?.medianSalary ?? s?.averageSalary ?? 0;
              const ratio = mode === 'count' ? count / maxCount : sal / maxSalary;
              const isSelected = selectedRegion === tile.name;

              const w = 92;
              const h = 78;
              const gap = 8;
              const x = 16 + (tile.col - 1) * (w + gap);
              const y = 14 + (tile.row - 1) * (h + gap);

              const labelValue =
                mode === 'count'
                  ? `${count}`
                  : sal > 0
                  ? `${Math.round(sal / 1000)}k€`
                  : 'N/D';

              return (
                <g
                  key={tile.code}
                  tabIndex={0}
                  role="button"
                  aria-label={`${tile.name}: ${count} ofertas${sal ? `, salario ${sal} euros` : ''}`}
                  aria-pressed={isSelected}
                  onClick={() => setSelectedRegion(tile.name)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setSelectedRegion(tile.name);
                    }
                  }}
                  className="cursor-pointer focus-visible:outline-none focus-visible:[&_rect]:stroke-[var(--accent-primary)] focus-visible:[&_rect]:stroke-[3px] group"
                >
                  <rect
                    x={x}
                    y={y}
                    width={w}
                    height={h}
                    rx={8}
                    strokeWidth={isSelected ? 2.5 : 1.25}
                    className={`transition-colors ${getHeatColors(ratio, isSelected)}`}
                  />
                  <text
                    x={x + 10}
                    y={y + 22}
                    fontSize="12"
                    fontWeight="600"
                    className={isSelected ? 'fill-white' : 'fill-[var(--text-primary)]'}
                  >
                    {tile.code}
                  </text>
                  <text
                    x={x + 10}
                    y={y + 46}
                    fontSize="16"
                    fontWeight="700"
                    className={isSelected ? 'fill-white' : 'fill-[var(--text-primary)]'}
                  >
                    {labelValue}
                  </text>
                  <text
                    x={x + 10}
                    y={y + 66}
                    fontSize="9.5"
                    className={isSelected ? 'fill-white/90' : 'fill-[var(--text-secondary)]'}
                  >
                    {tile.name.length > 14 ? `${tile.name.slice(0, 13)}…` : tile.name}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>

        {/* Panel de detalle de la región seleccionada */}
        <div className="lg:col-span-5">
          {activeStat && (
            <div className="p-5 rounded-[var(--r-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <span className="font-mono text-[12px] text-[var(--accent-primary)]">
                    REGIÓN {activeStat.code}
                    {selectedTech ? ` · ${selectedTech.toUpperCase()}` : ''}
                  </span>
                  <h3 className="text-[20px] font-medium text-[var(--text-primary)] m-0">
                    {activeStat.name}
                  </h3>
                </div>
                {loading && (
                  <span className="font-mono text-[12px] text-[var(--text-muted)]">Actualizando…</span>
                )}
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="p-3 rounded-[var(--r-sm)] bg-[var(--bg-surface)] border border-[var(--border-subtle)]">
                  <span className="text-[12px] text-[var(--text-muted)] block">Vacantes activas</span>
                  <strong className="font-mono tabular-nums text-[22px] text-[var(--text-primary)]">
                    {activeStat.count.toLocaleString('es-ES')}
                  </strong>
                </div>
                <div className="p-3 rounded-[var(--r-sm)] bg-[var(--bg-surface)] border border-[var(--border-subtle)]">
                  <span className="text-[12px] text-[var(--text-muted)] block">Teletrabajo</span>
                  <strong className="font-mono tabular-nums text-[22px] text-[var(--accent-primary)]">
                    {activeStat.remotePct}%
                  </strong>
                </div>
                <div className="p-3 rounded-[var(--r-sm)] bg-[var(--bg-surface)] border border-[var(--border-subtle)]">
                  <span className="text-[12px] text-[var(--text-muted)] block">Salario medio</span>
                  <strong className="font-mono tabular-nums text-[16px] text-[var(--status-emerald)]">
                    {activeStat.averageSalary ? `${activeStat.averageSalary.toLocaleString('es-ES')}€` : 'N/D'}
                  </strong>
                </div>
                <div className="p-3 rounded-[var(--r-sm)] bg-[var(--bg-surface)] border border-[var(--border-subtle)]">
                  <span className="text-[12px] text-[var(--text-muted)] block">Mediana P50</span>
                  <strong className="font-mono tabular-nums text-[16px] text-[var(--text-primary)]">
                    {activeStat.medianSalary ? `${activeStat.medianSalary.toLocaleString('es-ES')}€` : 'N/D'}
                  </strong>
                </div>
              </div>

              <div className="flex flex-wrap gap-2 pt-1">
                <Link
                  href={
                    activeTile?.href ||
                    (activeStat.name === 'Remoto'
                      ? '/trabajo-remoto'
                      : `/trabajos/informatica-tecnologia-en-${slugify(activeStat.name)}`)
                  }
                  className="btn-primary text-[13px] flex-1 justify-center"
                >
                  Ver ofertas en {activeStat.name} →
                </Link>
                <Link href={salaryLink} className="btn-secondary text-[13px]">
                  Salarios →
                </Link>
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
