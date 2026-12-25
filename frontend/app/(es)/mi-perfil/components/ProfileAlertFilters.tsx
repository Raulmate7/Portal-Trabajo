'use client';

import React from 'react';
import { sanitizeCustomTechKeyword } from '@/lib/techOptions';
import { TECH_LIST, TECH_VALUE_SET } from './types';

interface ProfileAlertFiltersProps {
  isEnglish: boolean;
  selectedTechs: string[];
  setSelectedTechs: React.Dispatch<React.SetStateAction<string[]>>;
  customKeywordInput: string;
  setCustomKeywordInput: (val: string) => void;
  operator: 'OR' | 'AND';
  setOperator: (op: 'OR' | 'AND') => void;
  frequency: string;
  setFrequency: (freq: string) => void;
  minSalaryPref: string;
  setMinSalaryPref: (sal: string) => void;
  remoteOnly: boolean;
  setRemoteOnly: (val: boolean) => void;
  previewCount: number | null;
  saveLoading: boolean;
  hasUnsavedChanges?: boolean;
  disabledNote?: string;
  onSavePreferences: () => void;
}

export default function ProfileAlertFilters({
  isEnglish,
  selectedTechs,
  setSelectedTechs,
  customKeywordInput,
  setCustomKeywordInput,
  operator,
  setOperator,
  frequency,
  setFrequency,
  minSalaryPref,
  setMinSalaryPref,
  remoteOnly,
  setRemoteOnly,
  previewCount,
  saveLoading,
  hasUnsavedChanges = false,
  disabledNote,
  onSavePreferences,
}: ProfileAlertFiltersProps) {
  const [kwNotice, setKwNotice] = React.useState('');

  const addCustomKeyword = () => {
    const clean = sanitizeCustomTechKeyword(customKeywordInput);
    const currentCustom = selectedTechs.filter((k) => !TECH_VALUE_SET.has(k));
    if (!clean) {
      setKwNotice(
        isEnglish
          ? 'Enter a valid keyword (letters, numbers, +, #, ., -).'
          : 'Introduce una keyword válida (letras, números, +, #, ., -).'
      );
      return;
    }
    if (selectedTechs.includes(clean)) {
      setKwNotice(isEnglish ? 'That keyword is already added.' : 'Esa keyword ya está añadida.');
      return;
    }
    if (currentCustom.length >= 8) {
      setKwNotice(
        isEnglish
          ? 'Maximum 8 custom keywords reached.'
          : 'Has alcanzado el máximo de 8 keywords personalizadas.'
      );
      return;
    }
    setKwNotice('');
    setSelectedTechs((prev) => [...prev, clean]);
    setCustomKeywordInput('');
  };

  return (
    <div id="profile-alert-filters" className="ui-card rounded-xl p-6 md:p-7 space-y-5">
      <div>
        <h2 className="text-lg font-semibold text-[var(--text-primary)]">
          {isEnglish ? 'Job Alert Filters' : 'Configuración de Alertas de Empleo'}
        </h2>
        <p className="text-[13px] text-[var(--text-secondary)] mt-1">
          {isEnglish
            ? 'Choose the technologies and frequency for your email alerts.'
            : 'Configura las tecnologías, operador OR/AND, salario mínimo y frecuencia.'}
        </p>
        {disabledNote && (
          <p className="mt-2.5 p-3 rounded-lg bg-[var(--status-amber-tint)] border border-[var(--border-featured)] text-[13px] text-[var(--status-amber)] m-0">
            {disabledNote}
          </p>
        )}
      </div>

      <div className="space-y-4">
        <div>
          <label className="font-mono text-[13px] font-medium uppercase text-[var(--text-muted)] tracking-wider mb-2 block">
            {isEnglish ? 'Preferred technologies' : 'Tecnologías Preferidas'}
          </label>
          <div className="flex flex-wrap gap-1.5">
            {TECH_LIST.map((t) => {
              const active = selectedTechs.includes(t.value);
              return (
                <button
                  key={t.value}
                  type="button"
                  aria-pressed={active}
                  onClick={() =>
                    setSelectedTechs((prev) =>
                      prev.includes(t.value) ? prev.filter((v) => v !== t.value) : [...prev, t.value]
                    )
                  }
                  className={`ui-btn-press min-h-[44px] font-mono text-[13px] px-3 py-2 rounded-md border font-medium transition-colors cursor-pointer ${
                    active
                      ? 'bg-[var(--accent-primary)] border-[var(--accent-primary)] text-white'
                      : 'bg-[var(--bg-subtle)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:border-[var(--border-strong)]'
                  }`}
                >
                  {t.label}
                </button>
              );
            })}
            {selectedTechs
              .filter((k) => !TECH_VALUE_SET.has(k))
              .map((customKw) => (
                <button
                  key={customKw}
                  type="button"
                  onClick={() => setSelectedTechs((prev) => prev.filter((v) => v !== customKw))}
                  className="min-h-[44px] font-mono text-[13px] px-3 py-2 rounded-md border bg-[var(--accent-primary)] border-[var(--accent-primary)] text-white cursor-pointer"
                  title="Quitar keyword personalizada"
                >
                  {customKw} ×
                </button>
              ))}
          </div>

          <div className="mt-3 flex gap-2 max-w-md">
            <input
              type="text"
              value={customKeywordInput}
              onChange={(e) => {
                setCustomKeywordInput(e.target.value);
                if (kwNotice) setKwNotice('');
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  addCustomKeyword();
                }
              }}
              placeholder={isEnglish ? 'Add custom keyword (e.g. Terraform, Next.js)' : 'Añadir otra keyword (ej. Terraform, Next.js)'}
              aria-label="Añadir keyword personalizada"
              className="flex-1 min-h-[44px] px-3 rounded-lg bg-[var(--bg-subtle)] border border-[var(--border-subtle)] text-sm text-[var(--text-primary)]"
            />
            <button
              type="button"
              onClick={addCustomKeyword}
              className="btn-secondary min-h-[44px] px-3.5 text-[13px] cursor-pointer"
            >
              + Añadir
            </button>
          </div>
          {kwNotice && (
            <p role="status" className="mt-1.5 text-[12px] text-[var(--status-amber)] m-0">
              {kwNotice}
            </p>
          )}
        </div>

        <div>
          <span className="font-mono text-[13px] font-medium uppercase text-[var(--text-muted)] tracking-wider mb-1.5 block">
            {isEnglish ? 'Matching rule' : 'Regla de coincidencia'}
          </span>
          <div className="flex flex-wrap gap-2">
            {(['OR', 'AND'] as const).map((op) => (
              <button
                key={op}
                type="button"
                aria-pressed={operator === op}
                onClick={() => setOperator(op)}
                className={`min-h-[44px] px-4 rounded-lg border text-[13px] font-medium cursor-pointer transition-colors ${
                  operator === op
                    ? 'bg-[var(--accent-primary)] border-[var(--accent-primary)] text-white'
                    : 'bg-[var(--bg-subtle)] border-[var(--border-subtle)] text-[var(--text-secondary)]'
                }`}
              >
                {op === 'OR' ? 'Alguna de estas tecnologías (OR)' : 'Todas a la vez (AND)'}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-1">
          <div>
            <label htmlFor="profile-alert-freq" className="font-mono text-[13px] font-medium uppercase text-[var(--text-muted)] tracking-wider mb-1.5 block">
              {isEnglish ? 'Frequency' : 'Frecuencia'}
            </label>
            <select
              id="profile-alert-freq"
              value={frequency}
              onChange={(e) => setFrequency(e.target.value)}
              className="w-full min-h-[44px] px-3.5 py-2 rounded-lg bg-[var(--bg-subtle)] border border-[var(--border-subtle)] text-sm text-[var(--text-primary)] focus:outline-none focus:border-[var(--border-accent)]"
            >
              <option value="weekly">Semanal (Resumen)</option>
              <option value="daily">Diaria</option>
              <option value="biweekly">Quincenal</option>
              <option value="monthly">Mensual</option>
            </select>
          </div>
          <div>
            <label htmlFor="profile-min-salary" className="font-mono text-[13px] font-medium uppercase text-[var(--text-muted)] tracking-wider mb-1.5 block">
              {isEnglish ? 'Min salary (€)' : 'Salario mínimo (€)'}
            </label>
            <select
              id="profile-min-salary"
              value={minSalaryPref}
              onChange={(e) => setMinSalaryPref(e.target.value)}
              className="w-full min-h-[44px] px-3.5 py-2 rounded-lg bg-[var(--bg-subtle)] border border-[var(--border-subtle)] text-sm text-[var(--text-primary)] focus:outline-none focus:border-[var(--border-accent)]"
            >
              <option value="">Cualquier salario</option>
              <option value="30000">Desde 30.000 €/año</option>
              <option value="40000">Desde 40.000 €/año</option>
              <option value="50000">Desde 50.000 €/año</option>
              <option value="60000">Desde 60.000 €/año</option>
              <option value="80000">Desde 80.000 €/año</option>
            </select>
          </div>
          <div className="flex items-end pb-1">
            <label htmlFor="profile-remote-only" className="flex items-center gap-2 min-h-[44px] cursor-pointer text-sm font-medium text-[var(--text-primary)]">
              <input
                id="profile-remote-only"
                type="checkbox"
                checked={remoteOnly}
                onChange={(e) => setRemoteOnly(e.target.checked)}
                className="h-4 w-4 rounded text-[var(--accent-primary)]"
              />
              {isEnglish ? '100% Remote only' : 'Solo 100% remoto'}
            </label>
          </div>
        </div>

        {previewCount !== null && (
          <div className="p-3 rounded-lg bg-[var(--bg-subtle)] border border-[var(--border-subtle)] space-y-1">
            <p className="font-mono text-[13px] text-[var(--text-primary)] m-0">
              ~{previewCount} ofertas activas esta semana cumplen estos criterios
            </p>
            {previewCount === 0 && operator === 'AND' && (
              <p className="text-[12px] text-[var(--status-amber)] m-0">
                Con &apos;Todas (AND)&apos; no hay vacantes activas ahora; prueba &apos;Alguna (OR)&apos; para recibir más oportunidades.
              </p>
            )}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={onSavePreferences}
            disabled={saveLoading}
            aria-busy={saveLoading}
            className="ui-btn-press min-h-[44px] px-5 py-2.5 rounded-lg bg-[var(--accent-primary)] hover:bg-[var(--accent-hover)] disabled:opacity-60 text-white font-medium text-[13px] sm:text-sm cursor-pointer transition-colors"
          >
            {saveLoading ? (isEnglish ? 'Saving...' : 'Guardando...') : isEnglish ? 'Save preferences' : 'Guardar preferencias'}
          </button>
          {hasUnsavedChanges && (
            <span
              role="status"
              className="font-mono text-[13px] font-medium px-2.5 py-1 rounded-md bg-[var(--status-amber-tint)] text-[var(--status-amber)] border border-[var(--border-featured)]"
            >
              {isEnglish ? 'Unsaved changes' : 'Tienes cambios sin guardar'}
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
