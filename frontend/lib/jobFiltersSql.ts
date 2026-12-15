import { escapeLikePattern } from './sqlUtils';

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

function buildBooleanFulltextQuery(raw: string): string {
  const trimmed = raw.trim();
  // Términos cortos (< 3 chars como Go/AI/QA) o con símbolos especiales (C++, C#, .NET, Node.js)
  // fallan con InnoDB FULLTEXT (min_token_size=3 / operadores booleanos); usar LIKE exacto (BUG-058).
  if (/[+#.]/.test(trimmed)) return '';
  const rawWords = trimmed.split(/\s+/).filter(Boolean);
  if (rawWords.some((w) => w.length < 3)) return '';

  const tokens = rawWords
    .map((t) => t.replace(/[+\-><()~*"@]+/g, '').trim())
    .filter((t) => t.length >= 3);
  if (tokens.length === 0) return '';
  return tokens.map((t) => `+${t}*`).join(' ');
}

export function buildJobFiltersWhere(
  filters: FilterOptions,
  startParamIndex: number = 1,
  useFulltext: boolean = true
): { whereSql: string; params: any[]; nextIndex: number } {
  let whereSql = '';
  const params: any[] = [];
  let paramIndex = startParamIndex;

  if (filters.query && filters.query.trim()) {
    const ft = useFulltext ? buildBooleanFulltextQuery(filters.query) : '';
    if (ft) {
      whereSql += ` AND MATCH(title, company, description_snippet) AGAINST ($${paramIndex} IN BOOLEAN MODE)`;
      params.push(ft);
      paramIndex++;
    } else {
      const qLike = `%${escapeLikePattern(filters.query.trim().toLowerCase())}%`;
      whereSql += ` AND (LOWER(title) LIKE $${paramIndex} ESCAPE '\\\\' OR LOWER(company) LIKE $${paramIndex} ESCAPE '\\\\' OR LOWER(COALESCE(description_snippet, '')) LIKE $${paramIndex} ESCAPE '\\\\')`;
      params.push(qLike);
      paramIndex++;
    }
  }

  if (filters.location && filters.location.trim()) {
    whereSql += ` AND LOWER(location) LIKE $${paramIndex} ESCAPE '\\\\'`;
    params.push(`%${escapeLikePattern(filters.location.trim().toLowerCase())}%`);
    paramIndex++;
  }

  if (filters.minSalary) {
    whereSql += ` AND (salary_min >= $${paramIndex} OR (salary_min IS NULL AND salary_max >= $${paramIndex}))`;
    params.push(filters.minSalary);
    paramIndex++;
  }

  if (filters.withSalary) {
    whereSql += ` AND ((salary_min IS NOT NULL AND salary_min > 0) OR (salary_max IS NOT NULL AND salary_max > 0) OR (salary IS NOT NULL AND TRIM(salary) != '' AND salary != '0'))`;
  }

  if (filters.modality) {
    if (filters.modality === 'remoto') {
      whereSql += ` AND (work_mode = 'remote' OR LOWER(location) LIKE '%remoto%' OR LOWER(location) LIKE '%remote%' OR LOWER(location) LIKE '%teletrabajo%')`;
    } else if (filters.modality === 'hibrido') {
      whereSql += ` AND (work_mode = 'hybrid' OR LOWER(location) LIKE '%hibrido%' OR LOWER(location) LIKE '%híbrido%' OR LOWER(location) LIKE '%hybrid%')`;
    } else if (filters.modality === 'presencial') {
      whereSql += ` AND (work_mode = 'onsite' OR (LOWER(location) NOT LIKE '%remoto%' AND LOWER(location) NOT LIKE '%remote%' AND LOWER(location) NOT LIKE '%teletrabajo%' AND LOWER(location) NOT LIKE '%hibrido%' AND LOWER(location) NOT LIKE '%híbrido%' AND LOWER(location) NOT LIKE '%hybrid%'))`;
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
      whereSql += ` AND (LOWER(title) LIKE '%junior%' OR LOWER(title) LIKE '%jr%' OR LOWER(title) LIKE '%sin experiencia%' OR LOWER(COALESCE(description_snippet, '')) LIKE '%junior%' OR LOWER(COALESCE(description_snippet, '')) LIKE '%jr%' OR LOWER(COALESCE(description_snippet, '')) LIKE '%sin experiencia%')`;
    } else if (filters.experience === 'mid') {
      whereSql += ` AND (LOWER(title) LIKE '%mid%' OR LOWER(title) LIKE '%semi-senior%' OR LOWER(title) LIKE '%semisenior%' OR LOWER(COALESCE(description_snippet, '')) LIKE '%mid%' OR LOWER(COALESCE(description_snippet, '')) LIKE '%semi-senior%' OR LOWER(COALESCE(description_snippet, '')) LIKE '%semisenior%')`;
    } else if (filters.experience === 'senior') {
      whereSql += ` AND (LOWER(title) LIKE '%senior%' OR LOWER(title) LIKE '%sr%' OR LOWER(title) LIKE '%lead%' OR LOWER(title) LIKE '%principal%' OR LOWER(COALESCE(description_snippet, '')) LIKE '%senior%' OR LOWER(COALESCE(description_snippet, '')) LIKE '%sr%' OR LOWER(COALESCE(description_snippet, '')) LIKE '%lead%' OR LOWER(COALESCE(description_snippet, '')) LIKE '%principal%')`;
    }
  }

  // CAT-004: Excluir siempre vacantes pendientes/bloqueadas por moderación
  whereSql += ` AND COALESCE(moderation_status, 'auto_scraper') NOT IN ('pending_ai', 'flagged_ai', 'manual_rejected')`;

  // CAT-004: Priorizar ámbito IT España/Europa/remoto real cuando no hay búsqueda manual específica
  if (!filters.query && !filters.location) {
    whereSql += ` AND LOWER(COALESCE(category, '')) != 'otros' AND LOWER(COALESCE(location, '')) NOT LIKE '%united states%' AND LOWER(COALESCE(location, '')) NOT LIKE '%, us%'`;
  }

  return { whereSql, params, nextIndex: paramIndex };
}
