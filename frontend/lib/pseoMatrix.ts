import pool from '@/lib/db';
import { getProgrammaticMarketInsights, ProgrammaticMarketInsights } from '@/lib/seoInsights';
import { extractAnnualSalaryEur } from '@/lib/salary';

export interface PseoRoleInfo {
  label: string;
  searchTerms: string[];
  roleTitle: string;
}

export const PSEO_ROLES: Record<string, PseoRoleInfo> = {
  python: { label: 'Python', searchTerms: ['python', 'django', 'fastapi'], roleTitle: 'Programador Python' },
  react: { label: 'React', searchTerms: ['react', 'reactjs', 'next.js'], roleTitle: 'Desarrollador React' },
  node: { label: 'Node.js', searchTerms: ['node', 'nodejs', 'nestjs'], roleTitle: 'Desarrollador Node.js' },
  java: { label: 'Java', searchTerms: ['java', 'spring'], roleTitle: 'Programador Java' },
  typescript: { label: 'TypeScript', searchTerms: ['typescript'], roleTitle: 'Desarrollador TypeScript' },
  javascript: { label: 'JavaScript', searchTerms: ['javascript', 'js'], roleTitle: 'Programador JavaScript' },
  aws: { label: 'AWS', searchTerms: ['aws', 'amazon web services'], roleTitle: 'Ingeniero AWS' },
  docker: { label: 'Docker', searchTerms: ['docker', 'contenedores'], roleTitle: 'Ingeniero Docker / DevOps' },
  kubernetes: { label: 'Kubernetes', searchTerms: ['kubernetes', 'k8s'], roleTitle: 'Ingeniero Kubernetes' },
  go: { label: 'Go', searchTerms: ['golang', 'go '], roleTitle: 'Programador Go' },
  rust: { label: 'Rust', searchTerms: ['rust'], roleTitle: 'Programador Rust' },
  php: { label: 'PHP', searchTerms: ['php', 'laravel', 'symfony'], roleTitle: 'Programador PHP' },
  csharp: { label: 'C# / .NET', searchTerms: ['c#', '.net', 'csharp'], roleTitle: 'Desarrollador .NET' },
  flutter: { label: 'Flutter', searchTerms: ['flutter', 'dart'], roleTitle: 'Desarrollador Flutter' },
  sql: { label: 'SQL', searchTerms: ['sql', 'postgresql', 'mysql'], roleTitle: 'Especialista SQL / Datos' },
  cybersecurity: { label: 'Ciberseguridad', searchTerms: ['ciberseguridad', 'cybersecurity', 'pentest', 'soc'], roleTitle: 'Especialista en Ciberseguridad' },
  terraform: { label: 'Terraform', searchTerms: ['terraform', 'iac'], roleTitle: 'Ingeniero Terraform' },
  devops: { label: 'DevOps', searchTerms: ['devops', 'sre', 'ci/cd'], roleTitle: 'Ingeniero DevOps' },
  backend: { label: 'Backend', searchTerms: ['backend', 'back-end'], roleTitle: 'Desarrollador Backend' },
  frontend: { label: 'Frontend', searchTerms: ['frontend', 'front-end'], roleTitle: 'Desarrollador Frontend' },
  fullstack: { label: 'Full Stack', searchTerms: ['fullstack', 'full-stack', 'full stack'], roleTitle: 'Desarrollador Full Stack' },
  data: { label: 'Data & IA', searchTerms: ['data engineer', 'data scientist', 'machine learning', 'datos'], roleTitle: 'Ingeniero de Datos / IA' },
  mobile: { label: 'Mobile', searchTerms: ['android', 'ios', 'mobile', 'kotlin', 'swift'], roleTitle: 'Desarrollador Mobile' },
  angular: { label: 'Angular', searchTerms: ['angular'], roleTitle: 'Desarrollador Angular' },
  vue: { label: 'Vue.js', searchTerms: ['vue', 'vuejs', 'nuxt'], roleTitle: 'Desarrollador Vue.js' },
  salesforce: { label: 'Salesforce', searchTerms: ['salesforce', 'apex'], roleTitle: 'Desarrollador Salesforce' },
};

export interface MatrixQueryResult {
  role: PseoRoleInfo;
  slug: string;
  jobs: any[];
  totalCount: number;
  avgSalary: number | null;
  p25: number | null;
  p75: number | null;
  remotePct: number;
  topCompanies: Array<{ name: string; count: number; avgSalary: number | null }>;
  insights: ProgrammaticMarketInsights | null;
  isIndexable: boolean;
}

export async function countPseoMatrix(
  slug: string,
  mode: 'junior' | 'freelance'
): Promise<number> {
  const cleanSlug = slug.toLowerCase().trim();
  const role = PSEO_ROLES[cleanSlug];
  if (!role) return 0;

  let client: any = null;
  try {
    client = await pool.connect();
    const params: any[] = [];
    const termConds = role.searchTerms.map((term) => {
      params.push(`%${term}%`);
      const p1 = `$${params.length}`;
      params.push(`%${term}%`);
      const p2 = `$${params.length}`;
      return `(title ILIKE ${p1} OR description_snippet ILIKE ${p2})`;
    });
    const modeClause =
      mode === 'junior'
        ? ` AND (title ILIKE '%junior%' OR title ILIKE '%jr%' OR title ILIKE '%trainee%' OR title ILIKE '%beca%' OR title ILIKE '%prácticas%' OR description_snippet ILIKE '%sin experiencia%' OR seniority_level = 'junior')`
        : ` AND (title ILIKE '%freelance%' OR title ILIKE '%contractor%' OR title ILIKE '%autónomo%' OR description_snippet ILIKE '%freelance%' OR description_snippet ILIKE '%contractor%')`;
    const sql = `SELECT COUNT(*) AS cnt FROM jobs WHERE is_active = TRUE AND (moderation_status IS NULL OR moderation_status NOT IN ('pending_ai','flagged_ai','manual_rejected')) AND (${termConds.join(' OR ')})${modeClause}`;
    const res = await client.query(sql, params);
    return Number(res.rows?.[0]?.cnt || 0);
  } catch {
    return 0;
  } finally {
    client?.release();
  }
}

export async function queryPseoMatrix(
  slug: string,
  mode: 'junior' | 'freelance' | 'remote_companies' | 'salary_guide'
): Promise<MatrixQueryResult | null> {
  const cleanSlug = slug.toLowerCase().trim();
  const role = PSEO_ROLES[cleanSlug];
  if (!role) return null;

  let client: any = null;
  try {
    client = await pool.connect();
    const params: any[] = [];
    const termConds = role.searchTerms.map((term) => {
      params.push(`%${term}%`);
      const p1 = `$${params.length}`;
      params.push(`%${term}%`);
      const p2 = `$${params.length}`;
      return `(title ILIKE ${p1} OR description_snippet ILIKE ${p2})`;
    });
    const modeClauses: Record<'junior' | 'freelance' | 'remote_companies' | 'salary_guide', string> = {
      junior: ` AND (title ILIKE '%junior%' OR title ILIKE '%jr%' OR title ILIKE '%trainee%' OR title ILIKE '%beca%' OR title ILIKE '%prácticas%' OR description_snippet ILIKE '%sin experiencia%' OR seniority_level = 'junior')`,
      freelance: ` AND (title ILIKE '%freelance%' OR title ILIKE '%contractor%' OR title ILIKE '%autónomo%' OR description_snippet ILIKE '%freelance%' OR description_snippet ILIKE '%contractor%')`,
      remote_companies: ` AND (location ILIKE '%remoto%' OR location ILIKE '%remote%' OR location ILIKE '%teletrabajo%' OR location ILIKE '%worldwide%')`,
      salary_guide: '',
    };
    const where = `is_active = TRUE AND (moderation_status IS NULL OR moderation_status NOT IN ('pending_ai','flagged_ai','manual_rejected')) AND (${termConds.join(' OR ')})${modeClauses[mode]}`;

    const jobsSql = `SELECT id, title, title_es, company, location, salary, salary_min, salary_max, salary_currency, category, created_at, url_source, is_featured
         FROM jobs
         WHERE ${where}
         ORDER BY is_featured DESC, created_at DESC
         LIMIT 24`;
    const statsSql = `SELECT company, salary, salary_min, salary_max, salary_currency, location, COUNT(*) OVER() AS total_cnt
         FROM jobs
         WHERE ${where}
         ORDER BY created_at DESC
         LIMIT 400`;

    const [jobsRes, statsRes, insights] = await Promise.all([
      client.query(jobsSql, params),
      client.query(statsSql, params),
      getProgrammaticMarketInsights(cleanSlug),
    ]);

    const statRows = statsRes.rows || [];
    const totalCount =
      statRows.length > 0
        ? parseInt(statRows[0]?.total_cnt || String(statRows.length), 10)
        : (jobsRes.rows?.length || 0);
    const salaries: number[] = [];
    let remoteCnt = 0;
    const companyMap = new Map<string, { count: number; salaries: number[] }>();

    for (const r of statRows) {
      const loc = String(r.location || '').toLowerCase();
      if (/remoto|remote|teletrabajo|worldwide/.test(loc)) remoteCnt++;

      const sal = extractAnnualSalaryEur(r, { minEur: 14000, maxEur: 180000 });
      if (sal) salaries.push(sal);

      const comp = String(r.company || '').trim();
      if (comp && comp !== 'Desconocida' && comp !== 'Confidencial') {
        const cur = companyMap.get(comp) || { count: 0, salaries: [] };
        cur.count += 1;
        if (sal) cur.salaries.push(sal);
        companyMap.set(comp, cur);
      }
    }

    salaries.sort((a, b) => a - b);
    const avgSalary =
      salaries.length > 0 ? Math.round(salaries.reduce((a, b) => a + b, 0) / salaries.length) : insights?.salaryAvg ?? null;
    const p25 = salaries.length >= 4 ? salaries[Math.floor(salaries.length * 0.25)] : insights?.salaryP25 ?? null;
    const p75 = salaries.length >= 4 ? salaries[Math.floor(salaries.length * 0.75)] : insights?.salaryP75 ?? null;
    const remotePct = statRows.length > 0 ? Math.round((remoteCnt / statRows.length) * 100) : insights?.remotePct ?? 0;

    const topCompanies = Array.from(companyMap.entries())
      .map(([name, info]) => ({
        name,
        count: info.count,
        avgSalary: info.salaries.length > 0 ? Math.round(info.salaries.reduce((a, b) => a + b, 0) / info.salaries.length) : null,
      }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 12);

    const hasSalaryEvidence = salaries.length >= 5 || (insights?.salarySampleCount ?? 0) >= 5;
    const isIndexable =
      mode === 'salary_guide'
        ? Boolean((insights && insights.isIndexable && hasSalaryEvidence) || (totalCount >= 5 && hasSalaryEvidence))
        : totalCount >= 5;

    return {
      role,
      slug: cleanSlug,
      jobs: jobsRes.rows || [],
      totalCount,
      avgSalary,
      p25,
      p75,
      remotePct,
      topCompanies,
      insights,
      isIndexable,
    };
  } catch (error) {
    console.error(`Error in queryPseoMatrix for ${cleanSlug} (${mode}):`, error);
    return {
      role,
      slug: cleanSlug,
      jobs: [],
      totalCount: 0,
      avgSalary: null,
      p25: null,
      p75: null,
      remotePct: 0,
      topCompanies: [],
      insights: null,
      isIndexable: false,
    };
  } finally {
    client?.release();
  }
}
