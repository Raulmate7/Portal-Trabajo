import pool from '@/lib/db';
import { extractAnnualSalaryEur } from '@/lib/salary';

export interface CcaaStat {
  name: string;
  count: number;
  averageSalary: number | null;
  code: string;
  colorClass: string;
}

export function mapLocationToCcaa(location: string): string {
  const loc = location.toLowerCase();
  if (loc.includes('madrid')) return 'Madrid';
  if (loc.includes('barcelona') || loc.includes('girona') || loc.includes('tarragona') || loc.includes('lleida') || loc.includes('cataluña') || loc.includes('catalunya')) return 'Cataluña';
  if (loc.includes('valencia') || loc.includes('alicante') || loc.includes('castellon') || loc.includes('comunidad valenciana')) return 'Comunidad Valenciana';
  if (loc.includes('sevilla') || loc.includes('malaga') || loc.includes('málaga') || loc.includes('granada') || loc.includes('cordoba') || loc.includes('cádiz') || loc.includes('cadiz') || loc.includes('almeria') || loc.includes('huelva') || loc.includes('jaen') || loc.includes('andalucía') || loc.includes('andalucia')) return 'Andalucía';
  if (loc.includes('bilbao') || loc.includes('san sebastian') || loc.includes('vitoria') || loc.includes('vizcaya') || loc.includes('alava') || loc.includes('guipuzcoa') || loc.includes('país vasco') || loc.includes('pais vasco') || loc.includes('euskadi')) return 'País Vasco';
  if (loc.includes('zaragoza') || loc.includes('huesca') || loc.includes('teruel') || loc.includes('aragón') || loc.includes('aragon')) return 'Aragón';
  if (loc.includes('santiago') || loc.includes('coruña') || loc.includes('vigo') || loc.includes('lugo') || loc.includes('ourense') || loc.includes('pontevedra') || loc.includes('galicia')) return 'Galicia';
  if (loc.includes('asturias') || loc.includes('gijon') || loc.includes('oviedo')) return 'Asturias';
  if (loc.includes('cantabria') || loc.includes('santander')) return 'Cantabria';
  if (loc.includes('navarra') || loc.includes('pamplona')) return 'Navarra';
  if (loc.includes('rioja') || loc.includes('logroño')) return 'La Rioja';
  if (loc.includes('murcia')) return 'Murcia';
  if (loc.includes('baleares') || loc.includes('mallorca') || loc.includes('ibiza') || loc.includes('menorca')) return 'Islas Baleares';
  if (loc.includes('canarias') || loc.includes('tenerife') || loc.includes('gran canaria') || loc.includes('palma')) return 'Islas Canarias';
  if (loc.includes('toledo') || loc.includes('ciudad real') || loc.includes('cuenca') || loc.includes('guadalajara') || loc.includes('albacete') || loc.includes('castilla la mancha') || loc.includes('castilla-la mancha')) return 'Castilla-La Mancha';
  if (loc.includes('valladolid') || loc.includes('leon') || loc.includes('león') || loc.includes('burgos') || loc.includes('salamanca') || loc.includes('segovia') || loc.includes('soria') || loc.includes('palencia') || loc.includes('zamora') || loc.includes('avila') || loc.includes('ávila') || loc.includes('castilla y leon') || loc.includes('castilla y león')) return 'Castilla y León';
  if (loc.includes('badajoz') || loc.includes('caceres') || loc.includes('cáceres') || loc.includes('extremadura')) return 'Extremadura';
  if (loc.includes('remoto') || loc.includes('remote') || loc.includes('teletrabajo')) return 'Remoto';
  return 'Otros';
}

const ccaaCodes: Record<string, string> = {
  'Madrid': 'MD',
  'Cataluña': 'CT',
  'Comunidad Valenciana': 'VC',
  'Andalucía': 'AN',
  'País Vasco': 'PV',
  'Aragón': 'AR',
  'Galicia': 'GA',
  'Asturias': 'AS',
  'Cantabria': 'CB',
  'Navarra': 'NC',
  'La Rioja': 'RI',
  'Murcia': 'MC',
  'Islas Baleares': 'IB',
  'Islas Canarias': 'CN',
  'Castilla-La Mancha': 'CM',
  'Castilla y León': 'CL',
  'Extremadura': 'EX',
  'Remoto': 'RM',
  'Otros': 'OT'
};

export async function getJobStatsByCcaa(): Promise<CcaaStat[]> {
  const client = await pool.connect();
  try {
    const res = await pool.query(
      `SELECT location, salary, salary_min, salary_max, salary_currency
       FROM jobs
       WHERE is_active = TRUE
         AND (moderation_status IS NULL OR moderation_status NOT IN ('pending_ai','flagged_ai','manual_rejected'))`
    );

    const ccaaStats: Record<string, { count: number; salarySum: number; salaryCount: number }> = {};
    const ccaas = [
      'Madrid', 'Cataluña', 'Comunidad Valenciana', 'Andalucía', 'País Vasco', 'Aragón', 'Galicia',
      'Asturias', 'Cantabria', 'Navarra', 'La Rioja', 'Murcia', 'Islas Baleares', 'Islas Canarias',
      'Castilla-La Mancha', 'Castilla y León', 'Extremadura', 'Remoto'
    ];

    ccaas.forEach((c) => {
      ccaaStats[c] = { count: 0, salarySum: 0, salaryCount: 0 };
    });
    ccaaStats['Otros'] = { count: 0, salarySum: 0, salaryCount: 0 };

    for (const row of res.rows) {
      const ccaa = mapLocationToCcaa(row.location || '');
      ccaaStats[ccaa].count++;

      const eur = extractAnnualSalaryEur(row, { minEur: 12000, maxEur: 180000 });
      if (eur !== null) {
        ccaaStats[ccaa].salarySum += eur;
        ccaaStats[ccaa].salaryCount++;
      }
    }

    return Object.keys(ccaaStats).map((name) => {
      const s = ccaaStats[name];
      const count = s.count;
      const averageSalary = s.salaryCount > 0 ? Math.round(s.salarySum / s.salaryCount) : null;
      const code = ccaaCodes[name] || 'OT';

      let colorClass = 'bg-[var(--bg-subtle)] text-[var(--text-secondary)] border-[var(--border-subtle)]';
      if (count > 400) {
        colorClass = 'bg-[#1f2de6] text-white border-[#1722b8]';
      } else if (count >= 150) {
        colorClass = 'bg-[#dce0fa] text-[#0b0c0e] border-[#1f2de6]';
      } else if (count >= 50) {
        colorClass = 'bg-[var(--bg-surface)] text-[var(--text-primary)] border-[var(--border-strong)]';
      }

      return {
        name,
        count,
        averageSalary,
        code,
        colorClass,
      };
    }).sort((a, b) => b.count - a.count);
  } catch (error) {
    console.error("Error al obtener estadísticas por CCAA:", error);
    return [];
  } finally {
    client.release();
  }
}
