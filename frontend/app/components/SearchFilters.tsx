"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useState, useEffect, useRef, useTransition } from "react";
import { stripSpanishAccents } from "@/lib/constants";
import { trackConversionEvent } from "@/lib/analytics";
import { TECH_TAXONOMY } from "@/lib/techTaxonomy";

const TECH_OPTIONS = Array.from(
  new Set([
    ...TECH_TAXONOMY.filter((t) => t.chipPriority !== undefined)
      .sort((a, b) => (a.chipPriority ?? 99) - (b.chipPriority ?? 99))
      .map((t) => t.displayName),
    "JavaScript",
    "Flutter",
    "Docker",
    "PHP",
    "SQL",
    "Android",
    "iOS",
  ])
);
const LOC_OPTIONS = ["Remoto", "Híbrido", "Madrid", "Barcelona", "Valencia", "Sevilla", "Málaga", "Zaragoza", "Bilbao"];

export default function SearchFilters() {
  const searchParams = useSearchParams();
  const { replace } = useRouter();
  const [isPending, startTransition] = useTransition();
  
  const [query, setQuery] = useState(searchParams?.get("q") || "");
  const [location, setLocation] = useState(searchParams?.get("location") || searchParams?.get("ubicacion") || "");
  const [modality, setModality] = useState(searchParams?.get("modality") || "");
  const [experience, setExperience] = useState(searchParams?.get("experience") || "");
  const [minSalary, setMinSalary] = useState(searchParams?.get("min_salary") || "");
  const [dateRange, setDateRange] = useState(searchParams?.get("date_range") || "");
  const [withSalary, setWithSalary] = useState(searchParams?.get("with_salary") === "1");
  const [sort, setSort] = useState(searchParams?.get("sort") || "recent");

  const [showTechSuggestions, setShowTechSuggestions] = useState(false);
  const [showLocSuggestions, setShowLocSuggestions] = useState(false);
  const [activeTechIdx, setActiveTechIdx] = useState(-1);
  const [activeLocIdx, setActiveLocIdx] = useState(-1);
  const techRef = useRef<HTMLDivElement>(null);
  const locRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const lastPushedQsRef = useRef<string | null>(null);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key !== "/" || event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }
      event.preventDefault();
      searchInputRef.current?.focus();
    }
    if (typeof window !== "undefined" && window.location.hash === "#search-q") {
      searchInputRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
      searchInputRef.current?.focus();
    }
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, []);

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (techRef.current && !techRef.current.contains(event.target as Node)) {
        setShowTechSuggestions(false);
      }
      if (locRef.current && !locRef.current.contains(event.target as Node)) {
        setShowLocSuggestions(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const [showAdvanced, setShowAdvanced] = useState(
    !!searchParams?.get("modality") || 
    !!searchParams?.get("experience") || 
    !!searchParams?.get("min_salary") || 
    !!searchParams?.get("date_range")
  );

  useEffect(() => {
    const currentQs = searchParams?.toString() || "";
    if (lastPushedQsRef.current !== null && currentQs === lastPushedQsRef.current) {
      return;
    }
    lastPushedQsRef.current = currentQs;
    setQuery(searchParams?.get("q") || "");
    setLocation(searchParams?.get("location") || searchParams?.get("ubicacion") || "");
    setModality(searchParams?.get("modality") || "");
    setExperience(searchParams?.get("experience") || "");
    setMinSalary(searchParams?.get("min_salary") || "");
    setDateRange(searchParams?.get("date_range") || "");
    setWithSalary(searchParams?.get("with_salary") === "1");
    setSort(searchParams?.get("sort") || "recent");
  }, [searchParams]);

  // BÚSQUEDA AUTOMÁTICA CON DEBOUNCE (400ms) sin sobrescribir ?page= en el montaje inicial (CAT-008)
  const mountedRef = useRef(false);
  useEffect(() => {
    const params = new URLSearchParams();
    if (query.trim()) params.set("q", query.trim());
    if (location.trim()) params.set("location", location.trim());
    if (modality) params.set("modality", modality);
    if (experience) params.set("experience", experience);
    if (minSalary) params.set("min_salary", minSalary);
    if (dateRange) params.set("date_range", dateRange);
    if (withSalary) params.set("with_salary", "1");
    if (sort && sort !== "recent") params.set("sort", sort);

    const lang = searchParams?.get("lang");
    if (lang === "en") params.set("lang", "en");

    const nextQsWithoutPage = params.toString();

    const currentWithoutPage = new URLSearchParams(searchParams?.toString() || "");
    currentWithoutPage.delete("page");
    if (currentWithoutPage.has("ubicacion") && !currentWithoutPage.has("location")) {
      currentWithoutPage.set("location", currentWithoutPage.get("ubicacion") || "");
      currentWithoutPage.delete("ubicacion");
    }
    const currQsWithoutPage = currentWithoutPage.toString();

    if (!mountedRef.current) {
      mountedRef.current = true;
      if (nextQsWithoutPage === currQsWithoutPage) return;
    }

    if (nextQsWithoutPage === currQsWithoutPage) {
      return;
    }

    const timer = setTimeout(() => {
      lastPushedQsRef.current = nextQsWithoutPage;
      startTransition(() => {
        replace(nextQsWithoutPage ? `/?${nextQsWithoutPage}` : "/");
      });
    }, 400);

    return () => clearTimeout(timer);
  }, [query, location, modality, experience, minSalary, dateRange, withSalary, sort, replace, searchParams]);

  const isEnglish = searchParams?.get("lang") === "en";

  const buildCurrentQs = () => {
    const params = new URLSearchParams();
    if (isEnglish) params.set("lang", "en");
    if (query.trim()) params.set("q", query.trim());
    if (location.trim()) params.set("location", location.trim());
    if (modality) params.set("modality", modality);
    if (experience) params.set("experience", experience);
    if (minSalary) params.set("min_salary", minSalary);
    if (dateRange) params.set("date_range", dateRange);
    if (withSalary) params.set("with_salary", "1");
    if (sort && sort !== "recent") params.set("sort", sort);
    return params.toString();
  };

  const flushNavigation = () => {
    const nextQs = buildCurrentQs();
    lastPushedQsRef.current = nextQs;
    startTransition(() => {
      replace(nextQs ? `/?${nextQs}` : "/");
    });
  };

  // Limpiar todos los filtros
  const clearFilters = () => {
    setQuery("");
    setLocation("");
    setModality("");
    setExperience("");
    setMinSalary("");
    setDateRange("");
    setWithSalary(false);
    setSort("recent");
    setShowAdvanced(false);
    const cleanQs = isEnglish ? "lang=en" : "";
    lastPushedQsRef.current = cleanQs;
    startTransition(() => {
      replace(cleanQs ? `/?${cleanQs}` : "/");
    });
  };

  const hasActiveFilters = !!query || !!location || !!modality || !!experience || !!minSalary || !!dateRange || withSalary || sort !== "recent";

  const normQ = stripSpanishAccents(query).toLowerCase();
  const normLoc = stripSpanishAccents(location).toLowerCase();
  const filteredTech = TECH_OPTIONS.filter((t) => stripSpanishAccents(t).toLowerCase().includes(normQ));
  const filteredLoc = LOC_OPTIONS.filter((l) => stripSpanishAccents(l).toLowerCase().includes(normLoc));

  return (
    <div id="search-q" role="search" className="ledger-card p-4 sm:p-5 scroll-mt-24">
      {/* BARRA UNIFICADA SPOTLIGHT / COMMAND-BAR (48px, 0ms focus) */}
      <div className="bg-[var(--bg-canvas)] border border-[var(--border-strong)] rounded-[var(--r-md)] flex flex-col md:flex-row divide-y md:divide-y-0 md:divide-x divide-[var(--border-subtle)] focus-within:border-[var(--accent-primary)] focus-within:outline focus-within:outline-2 focus-within:outline-[var(--accent-primary)] focus-within:outline-offset-1">
        {/* BUSCADOR */}
        <div
          className="flex-1 relative min-h-[48px] flex items-center"
          ref={techRef}
          onBlur={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
              setShowTechSuggestions(false);
              setActiveTechIdx(-1);
            }
          }}
        >
          <label htmlFor="search-tech-input" className="sr-only">
            {isEnglish ? "What role or tech stack are you looking for?" : "¿Qué cargo o tecnología buscas?"}
          </label>
          <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)] pointer-events-none" aria-hidden="true">
            <svg className="w-[18px] h-[18px]" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.75" d="M21 21l-4.35-4.35M10.5 18a7.5 7.5 0 100-15 7.5 7.5 0 000 15z" />
            </svg>
          </span>
          <input
            id="search-tech-input"
            name="q"
            ref={searchInputRef}
            type="text"
            role="combobox"
            aria-autocomplete="list"
            aria-expanded={showTechSuggestions && filteredTech.length > 0}
            aria-controls="search-tech-listbox"
            aria-activedescendant={activeTechIdx >= 0 && filteredTech[activeTechIdx] ? `tech-opt-${activeTechIdx}` : undefined}
            enterKeyHint="search"
            placeholder={isEnglish ? "Role, stack or company (React, Go, Python...)" : "Cargo, stack o empresa (React, Go, Python...)"}
            className="w-full min-h-[48px] pl-11 pr-12 py-2.5 bg-transparent outline-none text-[16px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)]"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setShowTechSuggestions(true);
              setActiveTechIdx(-1);
            }}
            onFocus={() => setShowTechSuggestions(true)}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                setShowTechSuggestions(false);
                setActiveTechIdx(-1);
              } else if (e.key === "ArrowDown") {
                if (!showTechSuggestions) setShowTechSuggestions(true);
                if (filteredTech.length > 0) {
                  e.preventDefault();
                  setActiveTechIdx((prev) => (prev + 1) % filteredTech.length);
                }
              } else if (e.key === "ArrowUp") {
                if (showTechSuggestions && filteredTech.length > 0) {
                  e.preventDefault();
                  setActiveTechIdx((prev) => (prev <= 0 ? filteredTech.length - 1 : prev - 1));
                }
              } else if (e.key === "Enter" && showTechSuggestions && activeTechIdx >= 0 && filteredTech[activeTechIdx]) {
                e.preventDefault();
                setQuery(filteredTech[activeTechIdx]);
                setShowTechSuggestions(false);
                setActiveTechIdx(-1);
              } else if (e.key === "Enter") {
                e.preventDefault();
                setShowTechSuggestions(false);
                flushNavigation();
              }
            }}
          />
          {query ? (
            <button
              type="button"
              onClick={() => setQuery("")}
              className="absolute right-1 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--status-danger)] w-11 h-11 flex items-center justify-center rounded-[var(--r-sm)] cursor-pointer"
              title="Borrar"
              aria-label="Borrar búsqueda"
            >
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          ) : (
            <kbd
              aria-hidden="true"
              className="hidden sm:inline-flex items-center justify-center absolute right-3 top-1/2 -translate-y-1/2 min-w-[24px] px-1.5 py-0.5 text-[13px] font-mono text-[var(--text-muted)] bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-[var(--r-sm)] pointer-events-none"
            >
              /
            </kbd>
          )}
          {showTechSuggestions && filteredTech.length > 0 && (
            <ul
              id="search-tech-listbox"
              role="listbox"
              aria-label="Sugerencias de tecnología"
              className="absolute z-20 left-0 right-0 top-full mt-1.5 bg-[var(--bg-surface)] border border-[var(--border-strong)] rounded-[var(--r-md)] shadow-[var(--shadow-overlay)] max-h-56 overflow-y-auto py-1"
            >
              {filteredTech.map((tech, idx) => (
                <li
                  key={tech}
                  id={`tech-opt-${idx}`}
                  role="option"
                  tabIndex={-1}
                  aria-selected={idx === activeTechIdx}
                  className={`px-3.5 min-h-[44px] flex items-center cursor-pointer text-[14px] font-mono ${
                    idx === activeTechIdx
                      ? "bg-[var(--accent-tint)] text-[var(--accent-primary)] font-medium"
                      : "text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
                  }`}
                  onClick={() => {
                    setQuery(tech);
                    setShowTechSuggestions(false);
                    setActiveTechIdx(-1);
                  }}
                >
                  {tech}
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* UBICACIÓN */}
        <div
          className="flex-1 md:max-w-xs relative min-h-[48px] flex items-center"
          ref={locRef}
          onBlur={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
              setShowLocSuggestions(false);
              setActiveLocIdx(-1);
            }
          }}
        >
          <label htmlFor="search-loc-input" className="sr-only">
            ¿En qué ciudad o provincia?
          </label>
          <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)] pointer-events-none" aria-hidden="true">
            <svg className="w-[18px] h-[18px]" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.75" d="M12 21s-6-5.686-6-10a6 6 0 1112 0c0 4.314-6 10-6 10z" />
              <circle cx="12" cy="11" r="2.25" strokeWidth="1.75" />
            </svg>
          </span>
          <input
            id="search-loc-input"
            type="text"
            role="combobox"
            aria-autocomplete="list"
            aria-expanded={showLocSuggestions && filteredLoc.length > 0}
            aria-controls="search-loc-listbox"
            aria-activedescendant={activeLocIdx >= 0 && filteredLoc[activeLocIdx] ? `loc-opt-${activeLocIdx}` : undefined}
            enterKeyHint="search"
            placeholder="Madrid, Barcelona, Remoto..."
            className="w-full min-h-[48px] pl-11 pr-11 py-2.5 bg-transparent outline-none text-[16px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)]"
            value={location}
            onChange={(e) => {
              setLocation(e.target.value);
              setShowLocSuggestions(true);
              setActiveLocIdx(-1);
            }}
            onFocus={() => setShowLocSuggestions(true)}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                setShowLocSuggestions(false);
                setActiveLocIdx(-1);
              } else if (e.key === "ArrowDown") {
                if (!showLocSuggestions) setShowLocSuggestions(true);
                if (filteredLoc.length > 0) {
                  e.preventDefault();
                  setActiveLocIdx((prev) => (prev + 1) % filteredLoc.length);
                }
              } else if (e.key === "ArrowUp") {
                if (showLocSuggestions && filteredLoc.length > 0) {
                  e.preventDefault();
                  setActiveLocIdx((prev) => (prev <= 0 ? filteredLoc.length - 1 : prev - 1));
                }
              } else if (e.key === "Enter" && showLocSuggestions && activeLocIdx >= 0 && filteredLoc[activeLocIdx]) {
                e.preventDefault();
                setLocation(filteredLoc[activeLocIdx]);
                setShowLocSuggestions(false);
                setActiveLocIdx(-1);
              }
            }}
          />
          {location && (
            <button
              type="button"
              onClick={() => setLocation("")}
              className="absolute right-1 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--status-danger)] w-11 h-11 flex items-center justify-center rounded-[var(--r-sm)] cursor-pointer"
              title="Borrar"
              aria-label="Borrar ubicación"
            >
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          )}
          {showLocSuggestions && filteredLoc.length > 0 && (
            <ul
              id="search-loc-listbox"
              role="listbox"
              aria-label="Sugerencias de ubicación"
              className="absolute z-20 left-0 right-0 top-full mt-1.5 bg-[var(--bg-surface)] border border-[var(--border-strong)] rounded-[var(--r-md)] shadow-[var(--shadow-overlay)] max-h-56 overflow-y-auto py-1"
            >
              {filteredLoc.map((loc, idx) => (
                <li
                  key={loc}
                  id={`loc-opt-${idx}`}
                  role="option"
                  tabIndex={-1}
                  aria-selected={idx === activeLocIdx}
                  className={`px-3.5 min-h-[44px] flex items-center cursor-pointer text-[14px] ${
                    idx === activeLocIdx
                      ? "bg-[var(--accent-tint)] text-[var(--accent-primary)] font-medium"
                      : "text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
                  }`}
                  onClick={() => {
                    setLocation(loc);
                    setShowLocSuggestions(false);
                    setActiveLocIdx(-1);
                  }}
                >
                  {loc}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      {/* FILTROS AVANZADOS EXPANDIBLES */}
      {showAdvanced && (
        <div className="mt-4 pt-4 border-t border-[var(--border-subtle)] grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {/* MODALIDAD */}
          <div>
            <label htmlFor="filter-modality" className="block text-[14px] font-medium text-[var(--text-primary)] mb-1.5">Modalidad</label>
            <select
              id="filter-modality"
              value={modality}
              onChange={(e) => setModality(e.target.value)}
              className="w-full min-h-[48px] px-3 py-2 border border-[var(--border-strong)] rounded-[var(--r-md)] focus:border-[var(--accent-primary)] outline-none bg-[var(--bg-surface)] text-[var(--text-primary)] text-[16px] cursor-pointer"
            >
              <option value="">Cualquier modalidad</option>
              <option value="remoto">100% Teletrabajo</option>
              <option value="hibrido">Híbrido / Mixto</option>
              <option value="presencial">Oficina / Presencial</option>
            </select>
          </div>

          {/* EXPERIENCIA */}
          <div>
            <label htmlFor="filter-experience" className="block text-[14px] font-medium text-[var(--text-primary)] mb-1.5">Experiencia</label>
            <select
              id="filter-experience"
              value={experience}
              onChange={(e) => setExperience(e.target.value)}
              className="w-full min-h-[48px] px-3 py-2 border border-[var(--border-strong)] rounded-[var(--r-md)] focus:border-[var(--accent-primary)] outline-none bg-[var(--bg-surface)] text-[var(--text-primary)] text-[16px] cursor-pointer"
            >
              <option value="">Cualquier experiencia</option>
              <option value="junior">Junior (0 - 2 años)</option>
              <option value="mid">Mid-level (2 - 5 años)</option>
              <option value="senior">Senior / Lead (5+ años)</option>
            </select>
          </div>

          {/* RANGO SALARIAL */}
          <div>
            <label htmlFor="filter-min-salary" className="block text-[14px] font-medium text-[var(--text-primary)] mb-1.5">Salario mínimo</label>
            <select
              id="filter-min-salary"
              value={minSalary}
              onChange={(e) => setMinSalary(e.target.value)}
              className="w-full min-h-[48px] px-3 py-2 border border-[var(--border-strong)] rounded-[var(--r-md)] focus:border-[var(--accent-primary)] outline-none bg-[var(--bg-surface)] text-[var(--text-primary)] text-[16px] cursor-pointer"
            >
              <option value="">Cualquier salario</option>
              <option value="20000">Más de 20.000€</option>
              <option value="30000">Más de 30.000€</option>
              <option value="40000">Más de 40.000€</option>
              <option value="50000">Más de 50.000€</option>
              <option value="60000">Más de 60.000€</option>
            </select>
          </div>

          {/* FECHA DE PUBLICACIÓN */}
          <div>
            <label htmlFor="filter-date-range" className="block text-[14px] font-medium text-[var(--text-primary)] mb-1.5">Publicación</label>
            <select
              id="filter-date-range"
              value={dateRange}
              onChange={(e) => setDateRange(e.target.value)}
              className="w-full min-h-[48px] px-3 py-2 border border-[var(--border-strong)] rounded-[var(--r-md)] focus:border-[var(--accent-primary)] outline-none bg-[var(--bg-surface)] text-[var(--text-primary)] text-[16px] cursor-pointer"
            >
              <option value="">Cualquier fecha</option>
              <option value="24h">Últimas 24 horas</option>
              <option value="week">Última semana</option>
              <option value="month">Último mes</option>
            </select>
          </div>
        </div>
      )}

      {/* ACCIONES Y CHIPS */}
      <div className="mt-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-3.5 border-t border-[var(--border-subtle)]">
        {/* Sugerencias rápidas (Chips) */}
        <div className="flex flex-wrap gap-2 items-center">
          <span className="text-[13px] font-mono text-[var(--text-muted)] mr-1">Stack:</span>
          {["React", "Node", "Python", "DevOps"].map((tech) => {
            const isActive = query.toLowerCase() === tech.toLowerCase();
            return (
              <button
                key={tech}
                onClick={() => setQuery(query === tech ? "" : tech)}
                type="button"
                aria-pressed={isActive}
                className={`ui-btn-press min-h-[44px] px-3 py-1.5 rounded-[var(--r-sm)] border font-mono text-[13px] font-medium transition-colors duration-150 cursor-pointer ${
                  isActive
                    ? "bg-[var(--accent-primary)] border-[var(--accent-primary)] text-[var(--p-action-ink)]"
                    : "bg-[var(--bg-subtle)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:border-[var(--border-strong)]"
                }`}
              >
                {tech}
              </button>
            );
          })}
          <div className="h-4 w-px bg-[var(--border-subtle)] mx-0.5 hidden sm:block" />
          <button
            onClick={() => setModality(modality === "remoto" ? "" : "remoto")}
            type="button"
            aria-pressed={modality === "remoto"}
            className={`ui-btn-press inline-flex items-center gap-1.5 min-h-[44px] px-3 py-1.5 rounded-[var(--r-sm)] border font-mono text-[13px] font-medium transition-colors duration-150 cursor-pointer ${
              modality === "remoto"
                ? "bg-[var(--status-emerald-tint)] border-[var(--status-emerald)] text-[var(--status-emerald)]"
                : "bg-[var(--bg-subtle)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:border-[var(--border-strong)]"
            }`}
          >
            <span className="w-1.5 h-1.5 rounded-full bg-[var(--status-emerald)]" aria-hidden="true" />
            Remoto
          </button>
          <button
            onClick={() => {
              const next = !withSalary;
              setWithSalary(next);
              trackConversionEvent('rdl_filter_toggled', { enabled: next });
            }}
            type="button"
            aria-pressed={withSalary}
            title={isEnglish ? 'Filter jobs with published salary (RDL 39/2026)' : 'Solo ofertas con salario publicado (RDL 39/2026)'}
            className={`ui-btn-press inline-flex items-center gap-1.5 min-h-[44px] px-3 py-1.5 rounded-[var(--r-sm)] border font-mono text-[13px] font-medium transition-colors duration-150 cursor-pointer ${
              withSalary
                ? "bg-[var(--status-emerald-tint)] border-[var(--status-emerald)] text-[var(--status-emerald)]"
                : "bg-[var(--bg-subtle)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:border-[var(--border-strong)]"
            }`}
          >
            {isEnglish ? 'With salary' : 'Con salario (RDL 39/2026)'}
          </button>
          {isPending && (
            <span className="text-[13px] font-mono text-[var(--text-muted)] ml-1" aria-live="polite">
              Filtrando…
            </span>
          )}
        </div>

        {/* Botones de acción */}
        <div className="flex flex-wrap items-center gap-2 self-end sm:self-auto">
          <select
            aria-label="Ordenar ofertas"
            value={sort}
            onChange={(e) => setSort(e.target.value)}
            className="min-h-[44px] px-3 py-2 border border-[var(--border-subtle)] rounded-[var(--r-md)] bg-[var(--bg-surface)] text-[var(--text-primary)] text-[14px] font-medium outline-none focus:border-[var(--accent-primary)] cursor-pointer"
          >
            <option value="recent">Más recientes</option>
            <option value="salary">Mayor salario</option>
          </select>
          {hasActiveFilters && (
            <button
              type="button"
              onClick={clearFilters}
              className="min-h-[44px] px-3 text-[14px] font-medium text-[var(--status-danger)] hover:underline cursor-pointer"
            >
              Limpiar filtros
            </button>
          )}

          <button
            type="button"
            onClick={() => setShowAdvanced(!showAdvanced)}
            aria-expanded={showAdvanced}
            className="min-h-[44px] px-3 text-[14px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] flex items-center gap-1.5 rounded-[var(--r-md)] hover:bg-[var(--bg-subtle)] transition-colors cursor-pointer"
          >
            <svg
              className={`w-4 h-4 transition-transform duration-150 ${showAdvanced ? "rotate-180" : ""}`}
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
              aria-hidden="true"
            >
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 9l-7 7-7-7" />
            </svg>
            <span>{showAdvanced ? "Ocultar filtros" : "Filtros avanzados"}</span>
            {(() => {
              const activeAdvancedCount = [modality, experience, minSalary, dateRange].filter(Boolean).length;
              return activeAdvancedCount > 0 ? (
                <span className="inline-flex items-center justify-center min-w-[20px] h-5 px-1.5 rounded-full bg-[var(--accent-primary)] text-[var(--p-action-ink)] font-mono text-[12px] font-medium tabular-nums">
                  {activeAdvancedCount}
                </span>
              ) : null;
            })()}
          </button>
        </div>
      </div>

      {/* CHIPS DE FILTROS ACTIVOS REMOVIBLES (M01-021) */}
      {(() => {
        const activeFilterChips: Array<{ key: string; label: string; onClear: () => void }> = [];
        if (query.trim()) activeFilterChips.push({ key: 'q', label: `Stack: ${query.trim()}`, onClear: () => setQuery('') });
        if (location.trim()) activeFilterChips.push({ key: 'loc', label: `Ubicación: ${location.trim()}`, onClear: () => setLocation('') });
        if (modality) {
          const modLabels: Record<string, string> = { remoto: 'Remoto', hibrido: 'Híbrido', presencial: 'Presencial' };
          activeFilterChips.push({ key: 'mod', label: `Modalidad: ${modLabels[modality] || modality}`, onClear: () => setModality('') });
        }
        if (experience) {
          const expLabels: Record<string, string> = { junior: 'Junior', mid: 'Mid-level', senior: 'Senior' };
          activeFilterChips.push({ key: 'exp', label: `Nivel: ${expLabels[experience] || experience}`, onClear: () => setExperience('') });
        }
        if (minSalary) activeFilterChips.push({ key: 'sal', label: `Desde ${Number(minSalary).toLocaleString('es-ES')}€`, onClear: () => setMinSalary('') });
        if (dateRange) {
          const dateLabels: Record<string, string> = isEnglish
            ? { '24h': 'Last 24h', week: 'Last week', month: 'Last month' }
            : { '24h': 'Últimas 24h', week: 'Última semana', month: 'Último mes' };
          activeFilterChips.push({ key: 'date', label: dateLabels[dateRange] || dateRange, onClear: () => setDateRange('') });
        }
        if (withSalary) activeFilterChips.push({ key: 'wsal', label: isEnglish ? 'With published salary (RDL 39/2026)' : 'Con salario publicado (RDL 39/2026)', onClear: () => setWithSalary(false) });
        if (sort === 'salary') activeFilterChips.push({ key: 'sort', label: isEnglish ? 'Sort: Highest salary' : 'Orden: Mayor salario', onClear: () => setSort('recent') });

        if (activeFilterChips.length === 0) return null;
        return (
          <div className="mt-3 pt-2.5 border-t border-[var(--border-subtle)] flex flex-wrap items-center gap-1.5" aria-label={isEnglish ? 'Active filters' : 'Filtros activos'}>
            <span className="text-[12px] font-mono text-[var(--text-muted)] mr-1">{isEnglish ? 'Active:' : 'Activos:'}</span>
            {activeFilterChips.map((chip) => (
              <button
                key={chip.key}
                type="button"
                onClick={chip.onClear}
                aria-label={isEnglish ? `Remove filter ${chip.label}` : `Quitar filtro ${chip.label}`}
                className="inline-flex items-center gap-1.5 min-h-[44px] px-3 py-1 rounded-[var(--r-sm)] bg-[var(--accent-tint)] border border-[var(--border-accent)] text-[var(--accent-primary)] font-mono text-[12px] font-medium hover:bg-[var(--bg-subtle)] transition-colors cursor-pointer"
              >
                <span>{chip.label}</span>
                <span aria-hidden="true" className="text-[14px] leading-none">×</span>
              </button>
            ))}
          </div>
        );
      })()}
    </div>
  );
}
