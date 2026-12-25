'use client';

import React from 'react';
import Link from 'next/link';
import { getJobSlug } from '@/lib/slug';
import { ApplicationStatus, cleanSimilarRoleKeywords, readLocalSavedJobs, updateLocalSavedJobMeta, writeLocalSavedJobs } from '@/lib/savedJobsStorage';
import { fetchJson } from '@/lib/fetchJson';
import { invalidateSharedSavedJobs } from '@/lib/clientSavedJobs';
import { SavedJob, STATUS_LABELS } from './types';

interface ProfileSavedJobsProps {
  isEnglish: boolean;
  queryParam: string;
  authMode: 'none' | 'session' | 'magic';
  savedJobs: SavedJob[];
  setSavedJobs: React.Dispatch<React.SetStateAction<SavedJob[]>>;
  onRemoveSavedJob: (jobId: string | number) => void;
  loadError?: string;
  onRetry?: () => void;
}

export default function ProfileSavedJobs({
  isEnglish,
  queryParam,
  authMode,
  savedJobs,
  setSavedJobs,
  onRemoveSavedJob,
  loadError = '',
  onRetry,
}: ProfileSavedJobsProps) {
  const [statusError, setStatusError] = React.useState('');
  const [openNoteId, setOpenNoteId] = React.useState<string | null>(null);
  const [noteDrafts, setNoteDrafts] = React.useState<Record<string, string>>({});
  const [savingNoteId, setSavingNoteId] = React.useState<string | null>(null);

  return (
    <div id="profile-saved-jobs" className="ui-card rounded-xl p-6 md:p-7 space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-semibold text-[var(--text-primary)]">
          {isEnglish ? 'Saved Jobs' : 'Ofertas Guardadas'}
        </h2>
        {!loadError && (
          <span className="font-mono tabular-nums bg-[var(--accent-tint)] border border-[var(--border-accent)] text-[var(--accent-primary)] text-[13px] font-semibold px-2.5 py-0.5 rounded-md">
            {savedJobs.length}
          </span>
        )}
      </div>

      {statusError && (
        <div role="alert" className="p-3 rounded-lg bg-[var(--status-danger-tint)] border border-[var(--border-subtle)] text-[13px] text-[var(--status-danger)]">
          {statusError}
        </div>
      )}

      {loadError ? (
        <div role="alert" className="p-4 rounded-lg bg-[var(--status-danger-tint)] border border-[var(--border-subtle)] text-[13px] text-[var(--status-danger)] flex flex-wrap items-center justify-between gap-3">
          <span>{loadError}</span>
          {onRetry && (
            <button
              type="button"
              onClick={onRetry}
              className="btn-secondary min-h-[40px] px-3.5 text-[13px] cursor-pointer"
            >
              {isEnglish ? 'Retry' : 'Reintentar'}
            </button>
          )}
        </div>
      ) : savedJobs.length === 0 ? (
        <p className="text-sm text-[var(--text-secondary)]">
          {isEnglish
            ? 'You have no saved jobs yet.'
            : 'Aún no tienes ofertas guardadas. Usa el botón de guardar en cualquier vacante.'}
        </p>
      ) : (
        <div className="space-y-2.5">
          {savedJobs.map((j) => {
            const slug = getJobSlug({ id: j.id, title: j.title, company: j.company });
            const similarHref = `/?q=${encodeURIComponent(cleanSimilarRoleKeywords(j.title))}${isEnglish ? '&lang=en' : ''}`;
            return (
              <div
                key={String(j.id)}
                className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-3.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)]"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <Link
                      href={`/job/${slug}${queryParam}`}
                      className="font-semibold text-sm text-[var(--text-primary)] hover:text-[var(--accent-primary)] truncate transition-colors"
                    >
                      {j.title}
                    </Link>
                    {j.isExpired && (
                      <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[13px] font-semibold bg-amber-500/15 text-amber-600 dark:text-amber-400 border border-amber-500/30 shrink-0">
                        {isEnglish
                          ? `Expired · deletes in ${j.daysRemaining ?? 0}d`
                          : j.daysRemaining && j.daysRemaining > 0
                            ? `Expirada · se eliminará en ${j.daysRemaining}d`
                            : 'Expirada · se eliminará hoy'}
                      </span>
                    )}
                  </div>
                  <p className="text-[13px] text-[var(--text-secondary)] truncate">
                    {j.company} · {j.location}
                  </p>
                  {authMode === 'session' && (
                    <div className="mt-1.5 space-y-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <select
                          aria-label={`Estado de candidatura para ${j.title}`}
                          value={j.applicationStatus || 'saved'}
                          onChange={async (e) => {
                            const nextStatus = e.target.value as ApplicationStatus;
                            const prevJobs = savedJobs;
                            const prevLocal = readLocalSavedJobs();
                            setStatusError('');
                            setSavedJobs((prev) =>
                              prev.map((item) =>
                                String(item.id) === String(j.id) ? { ...item, applicationStatus: nextStatus } : item
                              )
                            );
                            updateLocalSavedJobMeta(j.id, { applicationStatus: nextStatus }, { silent: true });
                            const res = await fetchJson('/api/auth/saved-jobs', {
                              method: 'PATCH',
                              headers: { 'Content-Type': 'application/json' },
                              body: JSON.stringify({ jobId: String(j.id), applicationStatus: nextStatus }),
                            });
                            if (!res.ok) {
                              setSavedJobs(prevJobs);
                              writeLocalSavedJobs(prevLocal, { silent: true });
                              setStatusError(res.error || 'No se pudo actualizar el estado. Inténtalo de nuevo.');
                            } else {
                              invalidateSharedSavedJobs();
                            }
                          }}
                          className="min-h-[44px] px-3 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[13px] text-[var(--text-primary)]"
                        >
                          {(Object.keys(STATUS_LABELS) as ApplicationStatus[]).map((st) => (
                            <option key={st} value={st}>
                              {STATUS_LABELS[st]}
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          onClick={() =>
                            setOpenNoteId((cur) => (cur === String(j.id) ? null : String(j.id)))
                          }
                          className="min-h-[44px] px-2.5 text-[12px] font-medium text-[var(--accent-primary)] hover:underline cursor-pointer"
                        >
                          {j.personalNote
                            ? (isEnglish ? 'Edit note' : 'Editar nota')
                            : (isEnglish ? '+ Private note' : '+ Nota privada')}
                        </button>
                      </div>
                      {openNoteId === String(j.id) && (
                        <div className="flex flex-col sm:flex-row gap-2">
                          <textarea
                            rows={2}
                            maxLength={500}
                            value={noteDrafts[String(j.id)] ?? j.personalNote ?? ''}
                            onChange={(e) =>
                              setNoteDrafts((prev) => ({ ...prev, [String(j.id)]: e.target.value }))
                            }
                            placeholder={isEnglish ? 'e.g. Salary range, recruiter contact...' : 'Ej. Banda salarial, contacto RRHH...'}
                            className="flex-1 p-2 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[13px] text-[var(--text-primary)]"
                          />
                          <button
                            type="button"
                            disabled={savingNoteId === String(j.id)}
                            onClick={async () => {
                              const idStr = String(j.id);
                              const nextNote = (noteDrafts[idStr] ?? j.personalNote ?? '').trim().slice(0, 500);
                              setSavingNoteId(idStr);
                              setStatusError('');
                              const res = await fetchJson('/api/auth/saved-jobs', {
                                method: 'PATCH',
                                headers: { 'Content-Type': 'application/json' },
                                body: JSON.stringify({ jobId: idStr, personalNote: nextNote }),
                              });
                              setSavingNoteId(null);
                              if (!res.ok) {
                                setStatusError(res.error || (isEnglish ? 'Could not save note.' : 'No se pudo guardar la nota.'));
                                return;
                              }
                              setSavedJobs((prev) =>
                                prev.map((item) =>
                                  String(item.id) === idStr ? { ...item, personalNote: nextNote } : item
                                )
                              );
                              updateLocalSavedJobMeta(j.id, { personalNote: nextNote }, { silent: true });
                              invalidateSharedSavedJobs();
                              setOpenNoteId(null);
                            }}
                            className="btn-primary min-h-[44px] px-3.5 text-[13px] cursor-pointer disabled:opacity-60"
                          >
                            {savingNoteId === String(j.id) ? (isEnglish ? 'Saving...' : 'Guardando...') : (isEnglish ? 'Save' : 'Guardar')}
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {j.isExpired ? (
                    <>
                      <Link
                        href={similarHref}
                        className="ui-btn-press min-h-[44px] inline-flex items-center px-4 py-2 rounded-md bg-[var(--accent-primary)] hover:bg-[var(--accent-hover)] text-white text-[13px] font-medium transition-colors"
                      >
                        {isEnglish ? 'Find similar →' : 'Buscar similares →'}
                      </Link>
                      <Link
                        href={`/job/${slug}${queryParam}`}
                        className="btn-secondary min-h-[44px] inline-flex items-center px-3.5 py-2 text-[13px] font-medium"
                      >
                        {isEnglish ? 'View details' : 'Ver detalle'}
                      </Link>
                    </>
                  ) : (
                    <Link
                      href={`/job/${slug}${queryParam}`}
                      className="ui-btn-press min-h-[44px] inline-flex items-center px-4 py-2 rounded-md bg-[var(--accent-primary)] hover:bg-[var(--accent-hover)] text-white text-[13px] font-medium transition-colors"
                    >
                      {isEnglish ? 'View' : 'Ver'}
                    </Link>
                  )}
                  <button
                    type="button"
                    onClick={() => onRemoveSavedJob(j.id)}
                    className="w-11 h-11 min-h-[44px] min-w-[44px] flex items-center justify-center border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-muted)] hover:text-[var(--status-danger)] rounded-md transition-colors cursor-pointer"
                    title="Eliminar de guardados"
                    aria-label="Eliminar de guardados"
                  >
                    <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M6 18L18 6M6 6l12 12" />
                    </svg>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
