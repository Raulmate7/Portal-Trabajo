import Link from 'next/link';
import { BASE_URL, safeJsonLdString } from '@/lib/constants';
import { slugify } from '@/lib/slug';
import { isOrganizationalAuthor } from '@/lib/blog-helpers';

interface Props {
  author: string;
  date: string;
  updatedAt?: string;
  slug?: string;
  readingTimeMinutes?: number;
  emitSchema?: boolean;
  hideAiNotice?: boolean;
  hideMetaBar?: boolean;
}

const AUTHOR_META: Record<string, { name: string; role: string; bio: string; initials: string }> = {
  'Equipo Portal Empleo': {
    name: 'Raúl M.',
    role: 'Creador y Editor Principal — Portal Trabajo IT',
    bio: 'Estudiante de Ingeniería Informática y desarrollador de software. Creó Portal Trabajo IT para aportar transparencia salarial y eliminar el ruido de las bolsas de empleo generalistas para la comunidad tech de España.',
    initials: 'RM',
  },
  'Ana García': {
    name: 'Ana García',
    role: 'Analista de Mercado Laboral IT — Portal Trabajo IT',
    bio: 'Especialista en análisis de tendencias de contratación tecnológica y datos salariales del sector IT en España con más de 7 años de experiencia.',
    initials: 'AG',
  },
  'Carlos Ruiz': {
    name: 'Carlos Ruiz',
    role: 'Especialista en DevOps y Cloud — Portal Trabajo IT',
    bio: 'Ingeniero de Infraestructura y Cloud Architect. Escribe sobre contenedores, CI/CD, kubernetes y mejores prácticas de arquitectura backend.',
    initials: 'CR',
  },
};

function getAuthorMeta(authorField: string) {
  return AUTHOR_META[authorField] ?? {
    name: authorField,
    role: 'Editor — Portal Trabajo IT',
    bio: 'Profesional del sector tecnológico con experiencia en el mercado de empleo IT en España.',
    initials: authorField.slice(0, 2).toUpperCase(),
  };
}

function formatDate(dateStr: string, locale = 'es-ES') {
  return new Date(dateStr).toLocaleDateString(locale, {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });
}

export default function AuthorBox({
  author,
  date,
  updatedAt,
  slug,
  readingTimeMinutes,
  emitSchema = true,
  hideAiNotice = false,
  hideMetaBar = false,
}: Props) {
  const meta = getAuthorMeta(author);
  const isOrg = isOrganizationalAuthor(author);
  const authorAnchor = isOrg ? 'equipo-editorial' : (slugify(meta.name) || 'raul-m');
  const authorUrl = `/sobre-nosotros#${authorAnchor}`;
  const publishedFormatted = formatDate(date);
  const updatedFormatted = updatedAt ? formatDate(updatedAt) : null;
  const shouldEmitPersonSchema = emitSchema && !isOrg;

  const personJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'Person',
    name: meta.name,
    jobTitle: meta.role,
    url: `${BASE_URL}${authorUrl}`,
  };

  return (
    <>
      {shouldEmitPersonSchema && (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: safeJsonLdString(personJsonLd) }}
        />
      )}
      <div className="mt-10 pt-8 border-t border-[var(--border-subtle)]">
        {/* Metadata bar */}
        {!hideMetaBar && (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-[13px] text-[var(--text-muted)] mb-6">
          <span className="inline-flex items-center gap-1.5">
            <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
            </svg>
            <time dateTime={date}>Publicado: {publishedFormatted}</time>
          </span>
          {updatedFormatted && (
            <span className="inline-flex items-center gap-1.5">
              <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
              </svg>
              <time dateTime={updatedAt}>Actualizado: {updatedFormatted}</time>
            </span>
          )}
          {readingTimeMinutes && (
            <span className="inline-flex items-center gap-1.5 tabular-nums">
              <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
              </svg>
              {readingTimeMinutes} min de lectura
            </span>
          )}
          </div>
        )}

        {/* Author card */}
        <div className="flex items-start gap-4 bg-[var(--bg-canvas)] rounded-[var(--r-lg)] border border-[var(--border-subtle)] p-5">
          {/* Avatar */}
          <div
            className="flex-shrink-0 flex items-center justify-center w-12 h-12 rounded-full bg-[var(--accent-primary)] text-[var(--accent-ink)] font-mono font-medium text-[15px]"
            aria-hidden="true"
          >
            {meta.initials}
          </div>
          {/* Info */}
          <div className="flex-1 min-w-0">
            <div className="flex flex-wrap items-center gap-2 mb-1">
              <Link
                href={authorUrl}
                className="font-medium text-[var(--text-primary)] hover:text-[var(--accent-primary)] transition-colors text-[15px]"
                rel="author"
              >
                {meta.name}
              </Link>
              <span className="inline-block bg-[var(--accent-tint)] text-[var(--accent-primary)] font-mono text-[13px] font-medium px-2.5 py-0.5 rounded-[var(--r-sm)]">
                Autor verificado
              </span>
            </div>
            <p className="text-[13px] text-[var(--accent-primary)] font-medium mb-1.5">{meta.role}</p>
            <p className={`text-[14px] text-[var(--text-secondary)] leading-relaxed ${hideAiNotice ? 'mb-1' : 'mb-3'}`}>{meta.bio}</p>

            {/* Transparencia Editorial y AI Act (Reglamento UE 2024/1689 Art. 50.2) */}
            {!hideAiNotice && (
              <div className="pt-3 border-t border-[var(--border-subtle)] text-[13px] text-[var(--text-muted)] leading-normal" data-article-slug={slug}>
                <strong className="text-[var(--text-primary)] font-medium">Transparencia Editorial (AI Act UE 2024/1689):</strong> Contenido revisado y validado bajo supervisión y responsabilidad editorial humana. Las herramientas analíticas o de asistencia de IA se emplean únicamente como soporte de agregación estadística y redacción técnica preliminar.
              </div>
            )}
          </div>
        </div>
      </div>
    </>
  );
}
