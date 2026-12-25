import { normalizeCitySearchTerms } from './constants';
import { escapeLikePattern } from './sqlUtils';

export const ACTIVE_MODERATED_JOB_SQL =
  "is_active = TRUE AND (moderation_status IS NULL OR moderation_status NOT IN ('pending_ai', 'flagged_ai', 'manual_rejected'))";

/**
 * R3-M06-002: Excluye fuentes restringidas por ToS (Himalayas, Remotive, WorkingNomads)
 * de feeds externos, RSS y landings de empresas internacionales.
 */
export const FEED_ELIGIBLE_JOB_SQL = `${ACTIVE_MODERATED_JOB_SQL}
  AND COALESCE(LOWER(source_key), '') NOT IN ('himalayas', 'remotive', 'workingnomads')
  AND COALESCE(description_snippet, '') NOT LIKE '[Fuente: Himalayas]%'
  AND COALESCE(LOWER(url_source), '') NOT LIKE '%himalayas.app%'
  AND COALESCE(description_snippet, '') NOT LIKE '[Fuente: Remotive]%'
  AND COALESCE(LOWER(url_source), '') NOT LIKE '%remotive.com%'
  AND COALESCE(description_snippet, '') NOT LIKE '[Fuente: WorkingNomads]%'
  AND COALESCE(LOWER(url_source), '') NOT LIKE '%workingnomads.com%'`;

export const EXCLUDED_ANONYMOUS_COMPANIES_SQL =
  "company IS NOT NULL AND LOWER(TRIM(company)) NOT IN ('desconocida', 'confidencial', 'confidential', 'startup', 'n/a', 'unknown', 'empresa', '')";

export const RELEVANT_IT_SCOPE_SQL = [
  "LOWER(COALESCE(category, '')) != 'otros'",
  "LOWER(COALESCE(location, '')) NOT LIKE '%united states%'",
  "LOWER(COALESCE(location, '')) NOT LIKE '%, us%'",
  "LOWER(COALESCE(location, '')) NOT LIKE '%india%'",
  "LOWER(COALESCE(location, '')) NOT LIKE '%poland%'",
  "LOWER(COALESCE(location, '')) NOT LIKE '%polonia%'",
  "LOWER(COALESCE(location, '')) NOT LIKE '%canada%'",
  "LOWER(COALESCE(location, '')) NOT LIKE '%canadá%'",
  "LOWER(COALESCE(location, '')) NOT LIKE '%costa rica%'",
  "LOWER(COALESCE(location, '')) NOT LIKE '%mexico%'",
  "LOWER(COALESCE(location, '')) NOT LIKE '%méxico%'",
  "LOWER(COALESCE(location, '')) NOT LIKE '%colombia%'",
  "LOWER(COALESCE(location, '')) NOT LIKE '%argentina%'",
  "LOWER(COALESCE(location, '')) NOT LIKE '%brazil%'",
  "LOWER(COALESCE(location, '')) NOT LIKE '%brasil%'",
  "LOWER(COALESCE(location, '')) NOT LIKE '%philippines%'",
  "LOWER(COALESCE(location, '')) NOT LIKE '%filipinas%'",
  "LOWER(COALESCE(location, '')) NOT LIKE '%pakistan%'",
  "LOWER(COALESCE(location, '')) NOT LIKE '%nigeria%'",
].join(' AND ');

export interface FilterOptions {
  query?: string;
  location?: string;
  minSalary?: number;
  withSalary?: boolean;
  sort?: 'recent' | 'salary';
  modality?: string; // 'remoto' | 'hibrido' | 'presencial'
  dateRange?: string; // '24h' | 'week' | 'month'
  experience?: string; // 'junior' | 'mid' | 'senior'
  beforeCreatedAt?: string;
  beforeId?: string;
}

const SHORT_TOKEN_ALIASES: Record<string, { regex: string; categoryHint?: string }> = {
  go: { regex: '(^|[^a-z0-9])(go|golang)([^a-z0-9]|$)', categoryHint: 'backend' },
  ai: { regex: '(^|[^a-z0-9])(ai|ia|artificial intelligence|inteligencia artificial)([^a-z0-9]|$)', categoryHint: 'data' },
  ia: { regex: '(^|[^a-z0-9])(ia|ai|inteligencia artificial|artificial intelligence)([^a-z0-9]|$)', categoryHint: 'data' },
  js: { regex: '(^|[^a-z0-9])(js|javascript)([^a-z0-9]|$)', categoryHint: 'frontend' },
  ts: { regex: '(^|[^a-z0-9])(ts|typescript)([^a-z0-9]|$)' },
  qa: { regex: '(^|[^a-z0-9])(qa|tester|test engineer)([^a-z0-9]|$)' },
  ui: { regex: '(^|[^a-z0-9])(ui|ux|ui/ux)([^a-z0-9]|$)' },
  ux: { regex: '(^|[^a-z0-9])(ux|ui/ux)([^a-z0-9]|$)' },
};

const SPECIAL_TERM_VARIANTS: Record<string, string[]> = {
  'node.js': ['node.js', 'nodejs'],
  'nodejs': ['nodejs', 'node.js'],
  'react.js': ['react.js', 'reactjs', 'react'],
  'reactjs': ['reactjs', 'react.js', 'react'],
  'vue.js': ['vue.js', 'vuejs', 'vue'],
  'vuejs': ['vuejs', 'vue.js', 'vue'],
  'next.js': ['next.js', 'nextjs', 'next js'],
  'nextjs': ['nextjs', 'next.js'],
  'c#': ['c#', 'csharp', '.net'],
  'csharp': ['csharp', 'c#'],
  '.net': ['.net', 'dotnet', 'asp.net'],
  'asp.net': ['asp.net', 'aspnet', '.net'],
  'c++': ['c++', 'cpp'],
  'cpp': ['cpp', 'c++'],
  'golang': ['golang', 'go'],
};

function buildBooleanQueryParts(raw: string): {
  fulltext: string;
  shortTokens: string[];
  specialMultiTerms: string[];
  isRawFallbackPhrase: boolean;
} {
  const trimmed = raw.trim();
  const rawWords = trimmed.split(/\s+/).filter(Boolean).slice(0, 6);
  // Queries con puntuación/operadores SQL potencian errores de sintaxis en FULLTEXT BOOLEAN MODE -> fallback seguro a LIKE
  if (/[;'=\\]/.test(trimmed)) {
    return { fulltext: '', shortTokens: [], specialMultiTerms: [], isRawFallbackPhrase: true };
  }

  // R3-M01-007: Clasificar palabra por palabra para no anular FULLTEXT en toda la consulta por un solo punto/+/♯
  const longTokens: string[] = [];
  const shortTokens: string[] = [];
  const specialMultiTerms: string[] = [];

  for (const word of rawWords) {
    if (/[+#.]/.test(word)) {
      specialMultiTerms.push(word);
      continue;
    }
    const clean = word.replace(/[+\-><()~*"@]+/g, '').trim();
    if (!clean) continue;
    if (clean.length >= 3) {
      longTokens.push(`+${clean}*`);
    } else {
      shortTokens.push(clean.toLowerCase());
    }
  }

  return {
    fulltext: longTokens.join(' '),
    shortTokens: shortTokens.slice(0, 3),
    specialMultiTerms: specialMultiTerms.slice(0, 4),
    isRawFallbackPhrase: false,
  };
}

function escapeMysqlRegexp(raw: string): string {
  return raw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export interface BuildJobFiltersOptions {
  includeModeration?: boolean;
  includeItScope?: boolean;
}

export { buildBooleanQueryParts, SPECIAL_TERM_VARIANTS };
export function buildJobFiltersWhere(
  filters: FilterOptions,
  startParamIndex: number = 1,
  useFulltext: boolean = true,
  useSeniorityCol: boolean = true,
  useExtendedSchemaCols: boolean = true,
  options: BuildJobFiltersOptions = {}
): { whereSql: string; params: any[]; nextIndex: number } {
  const includeModeration = options.includeModeration !== false;
  const includeItScope = options.includeItScope !== false;
  let whereSql = '';
  const params: any[] = [];
  let paramIndex = startParamIndex;

  if (filters.query && filters.query.trim()) {
    const trimmed = filters.query.trim();
    const parts = buildBooleanQueryParts(trimmed);

    if (useFulltext && parts.fulltext) {
      whereSql += ` AND MATCH(title, title_es, company, description_snippet, description_snippet_es) AGAINST ($${paramIndex} IN BOOLEAN MODE)`;
      params.push(parts.fulltext);
      paramIndex++;

      for (const shortTok of parts.shortTokens) {
        const alias = SHORT_TOKEN_ALIASES[shortTok];
        const rx = alias ? alias.regex : `(^|[^a-z0-9])${escapeMysqlRegexp(shortTok)}([^a-z0-9]|$)`;
        const textCond = `(LOWER(title) REGEXP $${paramIndex} OR LOWER(COALESCE(title_es, '')) REGEXP $${paramIndex})`;
        if (alias?.categoryHint) {
          whereSql += ` AND (${textCond} OR LOWER(COALESCE(category, '')) LIKE $${paramIndex + 1})`;
          params.push(rx, `%${alias.categoryHint}%`);
          paramIndex += 2;
        } else {
          whereSql += ` AND ${textCond}`;
          params.push(rx);
          paramIndex++;
        }
      }
      // Tokens con puntuación especial se combinan con AND junto a FULLTEXT
      for (const rawTerm of parts.specialMultiTerms) {
        const term = rawTerm.toLowerCase();
        const variants = SPECIAL_TERM_VARIANTS[term] || [term];
        const orClauses: string[] = [];
        for (const variant of variants) {
          const likeParam = `%${escapeLikePattern(variant)}%`;
          orClauses.push(
            `(LOWER(title) LIKE $${paramIndex} ESCAPE '\\\\' OR LOWER(COALESCE(title_es, '')) LIKE $${paramIndex} ESCAPE '\\\\' OR LOWER(company) LIKE $${paramIndex} ESCAPE '\\\\' OR LOWER(COALESCE(description_snippet, '')) LIKE $${paramIndex} ESCAPE '\\\\' OR LOWER(COALESCE(description_snippet_es, '')) LIKE $${paramIndex} ESCAPE '\\\\')`
          );
          params.push(likeParam);
          paramIndex++;
        }
        whereSql += ` AND (${orClauses.join(' OR ')})`;
      }
    } else if (parts.specialMultiTerms.length > 0) {
      const combinedTerms = [
        ...parts.specialMultiTerms,
        ...parts.fulltext.split(/\s+/).map((t) => t.replace(/[+*]/g, '')).filter(Boolean),
        ...parts.shortTokens,
      ].slice(0, 6);
      for (const rawTerm of combinedTerms) {
        const term = rawTerm.toLowerCase();
        const variants = SPECIAL_TERM_VARIANTS[term] || [term];
        const orClauses: string[] = [];
        for (const variant of variants) {
          const likeParam = `%${escapeLikePattern(variant)}%`;
          orClauses.push(
            `(LOWER(title) LIKE $${paramIndex} ESCAPE '\\\\' OR LOWER(COALESCE(title_es, '')) LIKE $${paramIndex} ESCAPE '\\\\' OR LOWER(company) LIKE $${paramIndex} ESCAPE '\\\\' OR LOWER(COALESCE(description_snippet, '')) LIKE $${paramIndex} ESCAPE '\\\\' OR LOWER(COALESCE(description_snippet_es, '')) LIKE $${paramIndex} ESCAPE '\\\\')`
          );
          params.push(likeParam);
          paramIndex++;
        }
        whereSql += ` AND (${orClauses.join(' OR ')})`;
      }
    } else if (parts.shortTokens.length > 0 && !/[+#.]/.test(trimmed)) {
      for (const shortTok of parts.shortTokens) {
        const alias = SHORT_TOKEN_ALIASES[shortTok];
        const rx = alias ? alias.regex : `(^|[^a-z0-9])${escapeMysqlRegexp(shortTok)}([^a-z0-9]|$)`;
        if (alias?.categoryHint) {
          whereSql += ` AND (LOWER(title) REGEXP $${paramIndex} OR LOWER(COALESCE(title_es, '')) REGEXP $${paramIndex} OR LOWER(COALESCE(category, '')) LIKE $${paramIndex + 1})`;
          params.push(rx, `%${alias.categoryHint}%`);
          paramIndex += 2;
        } else {
          whereSql += ` AND (LOWER(title) REGEXP $${paramIndex} OR LOWER(COALESCE(title_es, '')) REGEXP $${paramIndex} OR LOWER(COALESCE(description_snippet, '')) REGEXP $${paramIndex})`;
          params.push(rx);
          paramIndex++;
        }
      }
    } else if (parts.isRawFallbackPhrase) {
      const qLike = `%${escapeLikePattern(trimmed.toLowerCase())}%`;
      whereSql += ` AND (LOWER(title) LIKE $${paramIndex} ESCAPE '\\\\' OR LOWER(COALESCE(title_es, '')) LIKE $${paramIndex} ESCAPE '\\\\' OR LOWER(company) LIKE $${paramIndex} ESCAPE '\\\\' OR LOWER(COALESCE(description_snippet, '')) LIKE $${paramIndex} ESCAPE '\\\\' OR LOWER(COALESCE(description_snippet_es, '')) LIKE $${paramIndex} ESCAPE '\\\\')`;
      params.push(qLike);
      paramIndex++;
    } else {
      const words = trimmed.toLowerCase().split(/\s+/).filter(Boolean).slice(0, 4);
      for (const word of words) {
        const qLike = `%${escapeLikePattern(word)}%`;
        whereSql += ` AND (LOWER(title) LIKE $${paramIndex} ESCAPE '\\\\' OR LOWER(COALESCE(title_es, '')) LIKE $${paramIndex} ESCAPE '\\\\' OR LOWER(company) LIKE $${paramIndex} ESCAPE '\\\\' OR LOWER(COALESCE(description_snippet, '')) LIKE $${paramIndex} ESCAPE '\\\\' OR LOWER(COALESCE(description_snippet_es, '')) LIKE $${paramIndex} ESCAPE '\\\\')`;
        params.push(qLike);
        paramIndex++;
      }
    }
  }

  if (filters.location && filters.location.trim()) {
    const { canonicalSlug, likeTerms } = normalizeCitySearchTerms(filters.location);
    const orParts: string[] = [];
    if (useExtendedSchemaCols && canonicalSlug) {
      orParts.push(`normalized_city = $${paramIndex}`);
      params.push(canonicalSlug);
      paramIndex++;
      // Solo recurrir a LIKE cuando normalized_city aún es NULL (sargable sobre idx_jobs_city_active)
      for (const term of likeTerms.slice(0, 4)) {
        orParts.push(`(normalized_city IS NULL AND LOWER(location) LIKE $${paramIndex} ESCAPE '\\\\')`);
        params.push(`%${escapeLikePattern(term)}%`);
        paramIndex++;
      }
    } else {
      for (const term of likeTerms.slice(0, 4)) {
        orParts.push(`LOWER(location) LIKE $${paramIndex} ESCAPE '\\\\'`);
        params.push(`%${escapeLikePattern(term)}%`);
        paramIndex++;
      }
    }
    if (orParts.length > 0) {
      whereSql += ` AND (${orParts.join(' OR ')})`;
    }
  }

  if (filters.minSalary) {
    const eurFallbackExpr = `CASE WHEN UPPER(COALESCE(salary_currency, 'EUR')) = 'USD' THEN ROUND(COALESCE(salary_min, salary_max) * 0.92) WHEN UPPER(COALESCE(salary_currency, 'EUR')) = 'GBP' THEN ROUND(COALESCE(salary_min, salary_max) * 1.17) WHEN UPPER(COALESCE(salary_currency, 'EUR')) = 'CHF' THEN ROUND(COALESCE(salary_min, salary_max) * 1.06) WHEN UPPER(COALESCE(salary_currency, 'EUR')) = 'CAD' THEN ROUND(COALESCE(salary_min, salary_max) * 0.68) ELSE COALESCE(salary_min, salary_max) END`;
    // R3-M01-006: Predicado sargable para aprovechar idx_jobs_salary_eur
    whereSql += useExtendedSchemaCols
      ? ` AND (salary_min_eur >= $${paramIndex} OR (salary_min_eur IS NULL AND (${eurFallbackExpr}) >= $${paramIndex}))`
      : ` AND (${eurFallbackExpr}) >= $${paramIndex}`;
    params.push(filters.minSalary);
    paramIndex++;
  }

  if (filters.withSalary) {
    whereSql += ` AND ((salary_min IS NOT NULL AND salary_min > 0) OR (salary_max IS NOT NULL AND salary_max > 0) OR (salary IS NOT NULL AND TRIM(salary) != '' AND salary != '0'))`;
  }

  if (filters.modality) {
    if (filters.modality === 'remoto') {
      whereSql += ` AND (work_mode = 'remote' OR (work_mode IS NULL AND (LOWER(location) LIKE '%remoto%' OR LOWER(location) LIKE '%remote%' OR LOWER(location) LIKE '%teletrabajo%')))`;
    } else if (filters.modality === 'hibrido') {
      whereSql += ` AND (work_mode = 'hybrid' OR (work_mode IS NULL AND (LOWER(location) LIKE '%hibrido%' OR LOWER(location) LIKE '%híbrido%' OR LOWER(location) LIKE '%hybrid%')))`;
    } else if (filters.modality === 'presencial') {
      whereSql += ` AND (work_mode = 'onsite' OR (work_mode IS NULL AND COALESCE(LOWER(location), '') NOT LIKE '%remoto%' AND COALESCE(LOWER(location), '') NOT LIKE '%remote%' AND COALESCE(LOWER(location), '') NOT LIKE '%teletrabajo%' AND COALESCE(LOWER(location), '') NOT LIKE '%hibrido%' AND COALESCE(LOWER(location), '') NOT LIKE '%híbrido%' AND COALESCE(LOWER(location), '') NOT LIKE '%hybrid%'))`;
    }
  }

  if (filters.dateRange) {
    if (filters.dateRange === '24h') {
      whereSql += ` AND created_at >= DATE_SUB(NOW(), INTERVAL 1 DAY)`;
    } else if (filters.dateRange === 'week') {
      whereSql += ` AND created_at >= DATE_SUB(NOW(), INTERVAL 7 DAY)`;
    } else if (filters.dateRange === 'month') {
      whereSql += ` AND created_at >= DATE_SUB(NOW(), INTERVAL 30 DAY)`;
    }
  }

  if (filters.experience) {
    if (filters.experience === 'junior') {
      const rx = `(LOWER(COALESCE(title_es, title)) REGEXP '\\\\b(junior|jr\\\\.?|trainee|becario|entry[- ]level|sin experiencia)\\\\b' OR LOWER(title) REGEXP '\\\\b(junior|jr\\\\.?|trainee|entry[- ]level)\\\\b')`;
      whereSql += useSeniorityCol
        ? ` AND (seniority_level = 'junior' OR (seniority_level IS NULL AND ${rx}))`
        : ` AND ${rx}`;
    } else if (filters.experience === 'mid') {
      const rx = `(LOWER(COALESCE(title_es, title)) REGEXP '\\\\b(mid|mid-level|middle|semi[- ]?senior|pleno)\\\\b' OR LOWER(title) REGEXP '\\\\b(mid|mid-level|middle|semi[- ]?senior)\\\\b')`;
      whereSql += useSeniorityCol
        ? ` AND (seniority_level = 'mid' OR (seniority_level IS NULL AND ${rx}))`
        : ` AND ${rx}`;
    } else if (filters.experience === 'senior') {
      const rx = `(LOWER(COALESCE(title_es, title)) REGEXP '\\\\b(senior|sr\\\\.?|lead|principal|staff)\\\\b' OR LOWER(title) REGEXP '\\\\b(senior|sr\\\\.?|lead|principal|staff)\\\\b')`;
      whereSql += useSeniorityCol
        ? ` AND (seniority_level IN ('senior', 'lead') OR (seniority_level IS NULL AND ${rx}))`
        : ` AND ${rx}`;
    }
  }

  // CAT-004: Excluir siempre vacantes pendientes/bloqueadas por moderación
  if (includeModeration) {
    whereSql += ` AND COALESCE(moderation_status, 'auto_scraper') NOT IN ('pending_ai', 'flagged_ai', 'manual_rejected')`;
  }

  // R3-M01-008: Mantener ámbito IT España/Europa cuando solo hay búsqueda por texto (relajar si se especifica ubicación)
  if (includeItScope && !filters.location) {
    whereSql += ` AND ${RELEVANT_IT_SCOPE_SQL}`;
  }

  return { whereSql, params, nextIndex: paramIndex };
}
