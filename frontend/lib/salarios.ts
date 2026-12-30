import pool from './db';
import { escapeLikePattern } from './sqlUtils';
import { extractAnnualSalaryEur } from './salary';
import { execLocalRedisCommands } from './rate-limit';
import { cacheGetJson, cacheSetJson } from './redis';
import { resolveTechTaxonomy } from './techTaxonomy';

/**
 * M05-007 + Fase 3: Filtro geográfico compartido de mercado nacional español
 * (excluye divisas extranjeras, prácticas y hubs/remotos globales sin mezclar USD con España).
 */
export const SPAIN_NATIONAL_SALARY_FILTER = `
  AND (salary_currency IS NULL OR TRIM(salary_currency) = '' OR UPPER(salary_currency) IN ('EUR', '€'))
  AND NOT (
    (salary_currency IS NULL OR TRIM(salary_currency) = '')
    AND (
      COALESCE(salary, '') ILIKE '%$%'
      OR COALESCE(salary, '') ILIKE '%USD%'
      OR COALESCE(salary, '') ILIKE '%£%'
      OR COALESCE(salary, '') ILIKE '%GBP%'
    )
  )
  AND COALESCE(contract_type, 'full_time') != 'internship'
  AND COALESCE(location, '') NOT ILIKE '%United States%'
  AND COALESCE(location, '') NOT ILIKE '%USA%'
  AND COALESCE(location, '') NOT ILIKE '%United Kingdom%'
  AND COALESCE(location, '') NOT ILIKE '%London%'
  AND COALESCE(location, '') NOT ILIKE '%Switzerland%'
  AND COALESCE(location, '') NOT ILIKE '%Germany%'
  AND COALESCE(location, '') NOT ILIKE '%Canada%'
  AND COALESCE(location, '') NOT ILIKE '%Worldwide%'
  AND COALESCE(location, '') NOT ILIKE '%Remoto (Mundial%'
  AND COALESCE(location, '') NOT ILIKE '%Remoto (Internacional%'
  AND COALESCE(location, '') NOT ILIKE '%Americas%'
  AND COALESCE(location, '') NOT ILIKE '%LATAM%'
  AND COALESCE(location, '') NOT ILIKE '%Latin America%'
  AND COALESCE(location, '') NOT ILIKE '%APAC%'
  AND COALESCE(location, '') NOT ILIKE '%North America%'
  AND COALESCE(location, '') NOT ILIKE '%San Francisco%'
  AND COALESCE(location, '') NOT ILIKE '%New York%'
`;

export type SalaryGeoScope = 'spain_all' | 'spain_onsite_hybrid' | 'spain_eu_remote' | 'global_remote';

export const GLOBAL_REMOTE_LOCATION_SQL = `(
  COALESCE(location, '') ILIKE '%Worldwide%'
  OR COALESCE(location, '') ILIKE '%Remoto (Mundial%'
  OR COALESCE(location, '') ILIKE '%Remoto (Internacional%'
  OR COALESCE(location, '') ILIKE '%Americas%'
  OR COALESCE(location, '') ILIKE '%LATAM%'
  OR COALESCE(location, '') ILIKE '%Latin America%'
  OR COALESCE(location, '') ILIKE '%APAC%'
  OR COALESCE(location, '') ILIKE '%United States%'
  OR COALESCE(location, '') ILIKE '%USA%'
  OR LOWER(COALESCE(source_key, '')) IN ('remotive', 'remoteok', 'himalayas', 'workingnomads', 'wwr', 'pythonorg')
)`;

export interface TechDetail {
  label: string;
  icon: string;
  desc: string;
  baseAvg: number;
}

export interface CityDetail {
  label: string;
  factor: number;
}

export interface LevelDetail {
  label: string;
  factor: number;
  keywords: string[];
  desc: string;
}

export const TECH_DETAILS: Record<string, TechDetail> = {
  'react': { label: 'React', icon: '⚛️', desc: 'Desarrollador/a Frontend experto en React, hooks, estado y componentes.', baseAvg: 41000 },
  'angular': { label: 'Angular', icon: '🅰️', desc: 'Desarrollador/a Frontend especializado en Angular, TypeScript y RxJS.', baseAvg: 40000 },
  'vue': { label: 'Vue', icon: '💚', desc: 'Desarrollador/a Frontend especializado en Vue.js, Nuxt y composición reactiva.', baseAvg: 39500 },
  'javascript': { label: 'JavaScript', icon: '🟨', desc: 'Desarrollador/a JavaScript moderno (ES2024+, Web APIs y ecosistemas Node/Browser).', baseAvg: 40000 },
  'node': { label: 'Node.js', icon: '🟩', desc: 'Desarrollador/a Backend enfocado en Node.js, Express, NestJS y APIs.', baseAvg: 43000 },
  'python': { label: 'Python', icon: '🐍', desc: 'Programador/a Python para ciencia de datos, inteligencia artificial o desarrollo backend.', baseAvg: 44000 },
  'java': { label: 'Java', icon: '☕', desc: 'Desarrollador/a Java Enterprise, Spring Boot y microservicios.', baseAvg: 45000 },
  'typescript': { label: 'TypeScript', icon: '🔷', desc: 'Desarrollador/a de software especializado en tipado estático con TypeScript.', baseAvg: 43000 },
  'aws': { label: 'AWS', icon: '☁️', desc: 'Ingeniero/a Cloud de Amazon Web Services, infraestructura y serverless.', baseAvg: 48000 },
  'docker': { label: 'Docker', icon: '🐳', desc: 'Ingeniero/a DevOps enfocado en contenerización con Docker, CI/CD y despliegue.', baseAvg: 47000 },
  'kubernetes': { label: 'Kubernetes', icon: '☸️', desc: 'Ingeniero/a Platform y SRE especializado en orquestación de contenedores con Kubernetes.', baseAvg: 49000 },
  'flutter': { label: 'Flutter', icon: '📱', desc: 'Desarrollador/a Mobile de aplicaciones nativas híbridas con Flutter y Dart.', baseAvg: 39000 },
  'swift': { label: 'Swift', icon: '🍎', desc: 'Desarrollador/a iOS nativo con Swift, SwiftUI y arquitectura móvil.', baseAvg: 43000 },
  'csharp': { label: 'C# / .NET', icon: '🔵', desc: 'Programador/a C# y arquitectura .NET para aplicaciones robustas.', baseAvg: 42000 },
  'php': { label: 'PHP', icon: '🐘', desc: 'Desarrollador/a web con PHP, Laravel o Symfony.', baseAvg: 36000 },
  'sql': { label: 'SQL', icon: '🗃️', desc: 'Analista de datos o Administrador de Bases de Datos (DBA) especialista en SQL.', baseAvg: 38000 },
  'go': { label: 'Go', icon: '🐹', desc: 'Desarrollador/a Go (Golang) para backend, microservicios y sistemas de alta concurrencia.', baseAvg: 46000 },
  'rust': { label: 'Rust', icon: '🦀', desc: 'Programador/a Rust enfocado en rendimiento, seguridad de memoria y sistemas críticos.', baseAvg: 50000 },
  'ruby': { label: 'Ruby', icon: '💎', desc: 'Desarrollador/a Ruby, principalmente enfocado en Ruby on Rails.', baseAvg: 41000 },
  'scala': { label: 'Scala', icon: '🔴', desc: 'Programador/a Scala para procesamiento de datos distribuido y backend funcional.', baseAvg: 48000 },
  'elixir': { label: 'Elixir', icon: '💧', desc: 'Desarrollador/a Elixir y Phoenix para sistemas distribuidos y tolerantes a fallos.', baseAvg: 45000 },
  'salesforce': { label: 'Salesforce', icon: '☁️', desc: 'Desarrollador/a o Administrador/a Salesforce, Apex, Visualforce y LWC.', baseAvg: 38000 },
  'cybersecurity': { label: 'Ciberseguridad', icon: '🛡️', desc: 'Especialista en ciberseguridad, seguridad de la información, auditoría y hacking ético.', baseAvg: 44000 },
  'terraform': { label: 'Terraform', icon: '🏗️', desc: 'Ingeniero/a DevOps especializado en Infraestructura como Código (IaC) con Terraform.', baseAvg: 48000 },
  'cobol': { label: 'COBOL', icon: '💾', desc: 'Programador/a COBOL para sistemas heredados, banca y gran empresa.', baseAvg: 36000 },
};

export function getTechSalaryTitleFilter(
  techSlug: string,
  techLabel: string,
  paramStartIdx: number = 1
): { clause: string; params: string[]; nextParamIndex: number } {
  const rawSlug = techSlug.toLowerCase().trim();
  const tax = resolveTechTaxonomy(rawSlug);
  const slug = tax?.salariesSlug || tax?.canonicalSlug || rawSlug;
  if (slug === 'csharp' || slug === 'c#') {
    return {
      clause: `(title ILIKE $${paramStartIdx} ESCAPE '\\\\' OR title ILIKE $${paramStartIdx + 1} ESCAPE '\\\\')`,
      params: ['%c#%', '%.net%'],
      nextParamIndex: paramStartIdx + 2,
    };
  }
  if (slug === 'go' || slug === 'golang') {
    return {
      clause: `(title ILIKE $${paramStartIdx} ESCAPE '\\\\' OR LOWER(title) REGEXP $${paramStartIdx + 1})`,
      params: ['%golang%', '(^|[^a-z0-9])go([^a-z0-9]|$)'],
      nextParamIndex: paramStartIdx + 2,
    };
  }
  if (slug === 'java') {
    return {
      clause: `(title ILIKE $${paramStartIdx} ESCAPE '\\\\' AND title NOT ILIKE $${paramStartIdx + 1} ESCAPE '\\\\')`,
      params: ['%java%', '%javascript%'],
      nextParamIndex: paramStartIdx + 2,
    };
  }
  if (slug === 'nodejs' || slug === 'node') {
    return {
      clause: `(title ILIKE $${paramStartIdx} ESCAPE '\\\\' OR title ILIKE $${paramStartIdx + 1} ESCAPE '\\\\')`,
      params: ['%node.js%', '%nodejs%'],
      nextParamIndex: paramStartIdx + 2,
    };
  }
  if (slug === 'rust') {
    return {
      clause: `LOWER(title) REGEXP $${paramStartIdx}`,
      params: ['(^|[^a-z0-9])rust([^a-z0-9]|$)'],
      nextParamIndex: paramStartIdx + 1,
    };
  }
  const safeLabel = escapeLikePattern(techLabel.trim() || slug);
  return {
    clause: `title ILIKE $${paramStartIdx} ESCAPE '\\\\'`,
    params: [`%${safeLabel}%`],
    nextParamIndex: paramStartIdx + 1,
  };
}

export const DISPLAY_CITIES: Record<string, CityDetail> = {
  'madrid': { label: 'Madrid', factor: 1.05 },
  'barcelona': { label: 'Barcelona', factor: 1.02 },
  'valencia': { label: 'Valencia', factor: 0.92 },
  'sevilla': { label: 'Sevilla', factor: 0.88 },
  'bilbao': { label: 'Bilbao', factor: 0.98 },
  'malaga': { label: 'Málaga', factor: 0.95 },
  'zaragoza': { label: 'Zaragoza', factor: 0.89 },
  'alicante': { label: 'Alicante', factor: 0.90 },
  'vigo': { label: 'Vigo', factor: 0.88 },
  'coruna': { label: 'A Coruña', factor: 0.92 },
  'granada': { label: 'Granada', factor: 0.85 },
  'remoto': { label: 'Remoto', factor: 1.10 },
};

export const DISPLAY_LEVELS: Record<string, LevelDetail> = {
  'junior': {
    label: 'Junior',
    factor: 0.72,
    keywords: ['junior', 'jr', 'junior developer', 'trainee', 'becario', 'prácticas', 'entry level', 'sin experiencia'],
    desc: 'Profesionales en sus primeros 0-2 años de trayectoria. Requieren mentoría y se enfocan en asimilar buenas prácticas y resolver tareas delimitadas.'
  },
  'mid': {
    label: 'Mid',
    factor: 1.00,
    keywords: ['mid', 'semisenior', 'semi-senior', 'ssr', 'intermediate', '2 años', '3 años', '4 años'],
    desc: 'Profesionales con 2-5 años de experiencia. Tienen autonomía, resuelven problemas de complejidad media y colaboran activamente en decisiones de arquitectura.'
  },
  'senior': {
    label: 'Senior',
    factor: 1.38,
    keywords: ['senior', 'sr', 'lead', 'principal', 'tech lead', 'staff', '5 años', '6 años', '7 años'],
    desc: 'Profesionales con más de 5 años de experiencia contrastada. Diseñan sistemas complejos, guían a perfiles más jóvenes e impactan directamente en decisiones técnicas del negocio.'
  }
};

export interface SalaryData {
  count: number;
  average: number | null;
  median: number | null;
  min: number | null;
  max: number | null;
  p25: number | null;
  p75: number | null;
  message?: string;
}

export const REMOTE_JOB_MATCH_SQL =
  "(work_mode = 'remote' OR location ILIKE '%remoto%' OR location ILIKE '%remote%' OR location ILIKE '%teletrabajo%')";

export function isRemoteJobRow(row: {
  work_mode?: string | null;
  location?: string | null;
  title?: string | null;
  description_snippet?: string | null;
}): boolean {
  const wm = String(row.work_mode || '').toLowerCase().trim();
  if (wm === 'remote') return true;
  if (wm === 'hybrid' || wm === 'onsite') return false;
  const hay = `${row.location || ''} ${row.title || ''} ${row.description_snippet || ''}`.toLowerCase();
  return hay.includes('remoto') || hay.includes('teletrabajo') || hay.includes('remote');
}

export function canonicalizeSalaryQuery(
  tech: string,
  location: string,
  experience: string,
  geoScope: SalaryGeoScope = 'spain_all'
): { cleanTech: string; cleanLocation: string; cleanExperience: string; cleanScope: SalaryGeoScope; cacheKey: string } {
  const rawTech = (tech || '').toLowerCase().trim();
  const tax = resolveTechTaxonomy(rawTech);
  const cleanTech = tax?.salariesSlug || tax?.canonicalSlug || rawTech;
  const cleanLocation = (location || '').toLowerCase().trim();
  const cleanExperience = (experience || '').toLowerCase().trim();
  const cleanScope: SalaryGeoScope =
    geoScope === 'spain_onsite_hybrid' || geoScope === 'spain_eu_remote' || geoScope === 'global_remote'
      ? geoScope
      : 'spain_all';
  const cacheKey = `salarios:stats:v2:${cleanTech}:${cleanLocation}:${cleanExperience}:${cleanScope}`;
  return { cleanTech, cleanLocation, cleanExperience, cleanScope, cacheKey };
}

export async function calculateSalaryStats(
  tech: string,
  location: string,
  experience: string,
  geoScope: SalaryGeoScope = 'spain_all'
): Promise<SalaryData> {
  const { cleanTech, cleanLocation, cleanExperience, cleanScope, cacheKey } = canonicalizeSalaryQuery(
    tech,
    location,
    experience,
    geoScope
  );

  const redisUrl = process.env.REDIS_URL;
  if (redisUrl) {
    try {
      const [cachedRaw] = await execLocalRedisCommands(redisUrl, [['GET', cacheKey]]);
      if (typeof cachedRaw === 'string' && cachedRaw) {
        return JSON.parse(cachedRaw) as SalaryData;
      }
    } catch {}
  }

  const client = await pool.connect();
  try {
    let sql = `
      SELECT salary, salary_min, salary_max, salary_currency, title
      FROM jobs
      WHERE is_active = TRUE
        AND COALESCE(moderation_status, 'auto_scraper') NOT IN ('pending_ai', 'flagged_ai', 'manual_rejected')
        AND (
          (salary IS NOT NULL AND salary != 'Consultar' AND salary != '')
          OR salary_min IS NOT NULL
          OR salary_max IS NOT NULL
        )
    `;
    const params: any[] = [];
    let paramIndex = 1;

    if (cleanTech) {
      const techDetail = TECH_DETAILS[cleanTech];
      const titleFilter = getTechSalaryTitleFilter(cleanTech, techDetail?.label || cleanTech, paramIndex);
      sql += ` AND ${titleFilter.clause}`;
      params.push(...titleFilter.params);
      paramIndex = titleFilter.nextParamIndex;
    }

    if (cleanScope === 'global_remote') {
      sql += ` AND ${GLOBAL_REMOTE_LOCATION_SQL}`;
      sql += ` AND COALESCE(contract_type, 'full_time') != 'internship'`;
    } else if (cleanScope === 'spain_eu_remote') {
      sql += ` AND ${REMOTE_JOB_MATCH_SQL}`;
      sql += SPAIN_NATIONAL_SALARY_FILTER;
    } else if (cleanScope === 'spain_onsite_hybrid') {
      sql += ` AND NOT ${REMOTE_JOB_MATCH_SQL}`;
      sql += SPAIN_NATIONAL_SALARY_FILTER;
    } else if (cleanLocation === 'remoto') {
      sql += ` AND ${REMOTE_JOB_MATCH_SQL}`;
      sql += SPAIN_NATIONAL_SALARY_FILTER;
    } else if (cleanLocation) {
      sql += ` AND location ILIKE $${paramIndex} ESCAPE '\\\\'`;
      params.push(`%${escapeLikePattern(cleanLocation)}%`);
      paramIndex++;
      // R3-M05-008: En ciudades españolas aplicar exclusión de países no españoles coincidentes (ej. Madrid, Colombia)
      if (DISPLAY_CITIES[cleanLocation]) {
        sql += SPAIN_NATIONAL_SALARY_FILTER;
      }
    } else {
      // UX-015 & M05-007: En estadísticas generales de España (/salarios), aplicar filtro nacional unificado
      sql += SPAIN_NATIONAL_SALARY_FILTER;
    }

    // Filtrar por experiencia si se especifica
    if (cleanExperience === 'junior') {
      sql += ` AND (title ILIKE $${paramIndex} OR title ILIKE $${paramIndex + 1} OR title ILIKE $${paramIndex + 2})`;
      params.push('%junior%', '%jr%', '%trainee%');
      paramIndex += 3;
    } else if (cleanExperience === 'mid') {
      sql += ` AND (title ILIKE $${paramIndex} OR title ILIKE $${paramIndex + 1} OR title ILIKE $${paramIndex + 2} OR title ILIKE $${paramIndex + 3})`;
      params.push('%mid%', '%semi-senior%', '%semisenior%', '%intermediate%');
      paramIndex += 4;
    } else if (cleanExperience === 'senior') {
      sql += ` AND (title ILIKE $${paramIndex} OR title ILIKE $${paramIndex + 1} OR title ILIKE $${paramIndex + 2})`;
      params.push('%senior%', '%sr%', '%lead%');
      paramIndex += 3;
    }

    sql += ` ORDER BY created_at DESC LIMIT 5000`;

    const result = await client.query(sql, params);
    const rows = result.rows;

    // Procesar salarios mediante extractor unificado en EUR (BUG-011 / CAT-003 / CAT-011)
    const salaries: number[] = [];

    for (const row of rows) {
      const val = extractAnnualSalaryEur(row, { minEur: 15000, maxEur: cleanScope === 'global_remote' ? 300000 : 180000 });
      if (val !== null) {
        salaries.push(val);
      }
    }

    if (salaries.length === 0) {
      return {
        count: 0,
        average: null,
        median: null,
        min: null,
        max: null,
        p25: null,
        p75: null,
        message: 'No hay suficientes datos salariales para este filtro.',
      };
    }

    salaries.sort((a, b) => a - b);

    const average = Math.round(salaries.reduce((a, b) => a + b, 0) / salaries.length);
    const median = salaries[Math.floor(salaries.length / 2)];
    const min = salaries[0];
    const max = salaries[salaries.length - 1];
    const p25 = salaries[Math.floor(salaries.length * 0.25)];
    const p75 = salaries[Math.floor(salaries.length * 0.75)];

    const payload: SalaryData = {
      count: salaries.length,
      average,
      median,
      min,
      max,
      p25,
      p75,
    };

    if (redisUrl) {
      await execLocalRedisCommands(redisUrl, [
        ['SET', cacheKey, JSON.stringify(payload), 'EX', '1800'],
      ]).catch(() => {});
    }

    return payload;
  } catch (error) {
    console.error('Error in calculateSalaryStats:', error);
    return {
      count: 0,
      average: null,
      median: null,
      min: null,
      max: null,
      p25: null,
      p75: null,
      message: 'Error interno del servidor al calcular salarios.',
    };
  } finally {
    client.release();
  }
}

/**
 * M05-004 & M05-007: Lectura agregada desde seo_category_metrics (<6h) para evitar consultas repetidas sobre jobs.
 */
export async function getPrecomputedTechSalaryMap(techSlugs: string[]): Promise<Record<string, SalaryData>> {
  const cleanSlugs = techSlugs.map((s) => s.toLowerCase().trim()).filter(Boolean);
  if (cleanSlugs.length === 0) return {};
  const client = await pool.connect();
  try {
    const placeholders = cleanSlugs.map((_, i) => `$${i + 1}`).join(', ');
    const res = await client.query(
      `SELECT tech_slug, salary_sample_count, salary_avg, salary_median, salary_p25, salary_p75, salary_min_observed, salary_max_observed
       FROM seo_category_metrics
       WHERE route_type = 'salary'
         AND city_slug IS NULL
         AND seniority_slug IS NULL
         AND tech_slug IN (${placeholders})
         AND updated_at >= DATE_SUB(NOW(), INTERVAL 6 HOUR)`,
      cleanSlugs
    );
    const out: Record<string, SalaryData> = {};
    for (const r of res.rows || []) {
      const slug = String(r.tech_slug || '').toLowerCase();
      if (!slug) continue;
      out[slug] = {
        count: Number(r.salary_sample_count || 0),
        average: r.salary_avg !== null ? Number(r.salary_avg) : null,
        median: r.salary_median !== null ? Number(r.salary_median) : null,
        p25: r.salary_p25 !== null ? Number(r.salary_p25) : null,
        p75: r.salary_p75 !== null ? Number(r.salary_p75) : null,
        min: r.salary_min_observed !== null ? Number(r.salary_min_observed) : null,
        max: r.salary_max_observed !== null ? Number(r.salary_max_observed) : null,
      };
    }
    return out;
  } catch {
    return {};
  } finally {
    client.release();
  }
}

/**
 * Devuelve un Set con las rutas /salarios/* que cumplen el umbral real de indexación
 * (salary_sample_count >= 5 en seo_category_metrics, alineado con sitemaps/salaries.xml).
 * Si la tabla está vacía o no disponible, devuelve null para conservar fallback seguro.
 */
export async function getIndexableSalaryPathsSet(): Promise<Set<string> | null> {
  const cacheKey = 'seo:indexable_salary_paths:v1';
  const cached = await cacheGetJson<string[]>(cacheKey).catch(() => null);
  if (Array.isArray(cached)) {
    return new Set(cached.map((p) => String(p)));
  }

  const client = await pool.connect();
  try {
    const res = await client.query(
      `SELECT tech_slug, city_slug, seniority_slug
       FROM seo_category_metrics
       WHERE route_type = 'salary' AND salary_sample_count >= 5
       LIMIT 5000`
    );
    const rows = res.rows || [];
    if (rows.length === 0) return new Set();
    const paths = new Set<string>();
    for (const r of rows) {
      const tech = String(r.tech_slug || '').toLowerCase().trim();
      if (!tech || !TECH_DETAILS[tech]) continue;
      let p = `/salarios/${tech}`;
      if (r.city_slug) p += `/${String(r.city_slug).toLowerCase().trim()}`;
      if (r.seniority_slug && ['junior', 'mid', 'senior'].includes(String(r.seniority_slug).toLowerCase().trim())) {
        p += `/${String(r.seniority_slug).toLowerCase().trim()}`;
      }
      paths.add(p);
    }
    await cacheSetJson(cacheKey, Array.from(paths), 600).catch(() => {});
    return paths;
  } catch {
    return null;
  } finally {
    client.release();
  }
}
