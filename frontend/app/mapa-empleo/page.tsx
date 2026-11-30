import { Metadata } from 'next';
import Link from 'next/link';
import AdBanner from '@/components/AdBanner';
import SubscribeForm from '@/components/SubscribeForm';
import Breadcrumbs from '@/components/Breadcrumbs';
import pool from '@/lib/db';
import { BASE_URL , safeJsonLdString } from '@/lib/constants';
import { slugify } from '@/lib/slug';

export const revalidate = 86400; // Cache de 24h (ISR)

export const metadata: Metadata = {
  title: 'Mapa del Empleo IT en España 2026 | Estadísticas y Salarios',
  description: 'Descubre en qué comunidades autónomas y ciudades hay más ofertas de empleo tecnológico en España. Consulta salarios medios y vacantes activas.',
  alternates: {
    canonical: `${BASE_URL}/mapa-empleo`,
  }
};

interface CcaaStat {
  name: string;
  count: number;
  averageSalary: number | null;
  code: string;
  colorClass: string;
}

function mapLocationToCcaa(location: string): string {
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

async function getJobStatsByCcaa(): Promise<CcaaStat[]> {
  const client = await pool.connect();
  try {
    const res = await pool.query(
      `SELECT location, salary_min, salary_max FROM jobs WHERE is_active = TRUE`
    );
    
    const ccaaStats: Record<string, { count: number; salarySum: number; salaryCount: number }> = {};
    
    const ccaas = [
      'Madrid', 'Cataluña', 'Comunidad Valenciana', 'Andalucía', 'País Vasco', 'Aragón', 'Galicia',
      'Asturias', 'Cantabria', 'Navarra', 'La Rioja', 'Murcia', 'Islas Baleares', 'Islas Canarias',
      'Castilla-La Mancha', 'Castilla y León', 'Extremadura', 'Remoto'
    ];
    
    ccaas.forEach(c => {
      ccaaStats[c] = { count: 0, salarySum: 0, salaryCount: 0 };
    });
    ccaaStats['Otros'] = { count: 0, salarySum: 0, salaryCount: 0 };

    for (const row of res.rows) {
      const ccaa = mapLocationToCcaa(row.location || '');
      ccaaStats[ccaa].count++;

      // Calcular salarios medios
      if (row.salary_min) {
        const min = parseFloat(row.salary_min);
        const max = row.salary_max ? parseFloat(row.salary_max) : min;
        const avg = (min + max) / 2;
        if (avg >= 12000 && avg <= 150000) {
          ccaaStats[ccaa].salarySum += avg;
          ccaaStats[ccaa].salaryCount++;
        }
      }
    }

    return Object.keys(ccaaStats).map(name => {
      const s = ccaaStats[name];
      const count = s.count;
      const averageSalary = s.salaryCount > 0 ? Math.round(s.salarySum / s.salaryCount) : null;
      const code = ccaaCodes[name] || 'OT';

      // Escala coroplética de 4 pasos basada en densidad (Cobalt Blueprint & Stone)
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
        colorClass
      };
    }).sort((a, b) => b.count - a.count);
  } catch (error) {
    console.error("Error al obtener estadísticas por CCAA:", error);
    return [];
  } finally {
    client.release();
  }
}

export default async function MapaEmpleoPage() {
  const isEnglish = false;
  const stats = await getJobStatsByCcaa();
  const totalActiveJobs = stats.reduce((sum, s) => sum + s.count, 0);

  const datasetJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'Dataset',
    'name': 'Distribución Geográfica del Empleo IT en España 2026',
    'description': 'Datos agregados sobre vacantes activas e ingresos promedio de programadores y técnicos por comunidad autónoma en España.',
    'creator': {
      '@type': 'Organization',
      'name': 'Portal Trabajo IT'
    },
    'distribution': [
      {
        '@type': 'DataDownload',
        'encodingFormat': 'application/json',
        'contentUrl': `${BASE_URL}/api/stats/ccaa`
      }
    ]
  };

  const faqJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    'mainEntity': [
      {
        '@type': 'Question',
        'name': '¿Dónde hay más ofertas de empleo tecnológico en España?',
        'acceptedAnswer': {
          '@type': 'Answer',
          'text': 'La Comunidad de Madrid y Cataluña (principalmente Barcelona) concentran más del 60% de las ofertas de empleo IT en España, seguidas de la modalidad de teletrabajo (100% remoto) y la Comunidad Valenciana.'
        }
      },
      {
        '@type': 'Question',
        'name': '¿Cuál es el salario medio de un programador en Madrid comparado con remoto?',
        'acceptedAnswer': {
          '@type': 'Answer',
          'text': 'Las ofertas en modalidad 100% remota y en Madrid registran los salarios promedio más altos del país, superando habitualmente la mediana nacional debido a la competencia por perfiles experimentados.'
        }
      }
    ]
  };

  return (
    <main className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)] pb-16">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: safeJsonLdString(datasetJsonLd) }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: safeJsonLdString(faqJsonLd) }}
      />

      {/* Cabecera Operativa */}
      <header className="bg-[var(--bg-surface)] border-b border-[var(--border-subtle)] pt-[calc(var(--nav)+24px)] pb-8">
        <div className="wrap space-y-4">
          <Breadcrumbs items={[
            { label: 'Inicio', href: '/' },
            { label: 'Recursos', href: '/recursos' },
            { label: 'Mapa de empleo IT' }
          ]} />
          <div className="max-w-3xl space-y-2">
            <span className="font-mono text-[13px] font-medium text-[var(--accent-primary)] block">
              GEOGRAFÍA DEL MERCADO TECH · ESPAÑA 2026
            </span>
            <h1 className="text-[var(--t-h2)] font-medium leading-[1.08] tracking-[var(--display-tracking)] text-[var(--text-primary)] m-0">
              Mapa de empleo IT y salarios en España
            </h1>
            <p className="text-[16px] text-[var(--text-secondary)] leading-relaxed m-0">
              Distribución de vacantes activas y retribuciones medias por comunidad autónoma.
            </p>
          </div>
        </div>
      </header>

      <div className="wrap py-8 space-y-8">
        <AdBanner variant="inline" />

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Mapa Visual en Cuadrícula + Tabla CCAA */}
          <div className="lg:col-span-8 space-y-6">
            <div className="ledger-card p-6 md:p-8 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-[20px] font-medium tracking-[-0.02em] text-[var(--text-primary)] m-0">
                  Distribución de oportunidades activas
                </h2>
                <span className="font-mono tabular-nums text-[13px] text-[var(--text-muted)]">
                  Total: {totalActiveJobs.toLocaleString('es-ES')} vacantes
                </span>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3.5">
                {stats.slice(0, 9).map((s) => (
                  <div
                    key={s.name}
                    className={`p-4 rounded-[var(--r-md)] border flex flex-col justify-between gap-2 ${s.colorClass}`}
                  >
                    <div className="flex justify-between items-center gap-2">
                      <span className="text-[13px] font-medium truncate">{s.name}</span>
                      <span className="font-mono text-[13px] opacity-80 shrink-0">{s.code}</span>
                    </div>
                    <div>
                      <span className="font-mono tabular-nums text-[24px] font-medium block leading-none">{s.count}</span>
                      <span className="text-[13px] opacity-80">{s.count === 1 ? 'Oferta' : 'Ofertas activas'}</span>
                    </div>
                    {s.averageSalary && (
                      <span className="font-mono tabular-nums text-[13px] font-medium pt-1.5 border-t border-current/15 block">
                        {s.averageSalary.toLocaleString('es-ES')}€ {isEnglish ? 'avg' : 'medio'}
                      </span>
                    )}
                  </div>
                ))}
              </div>

              <p className="text-[13px] text-[var(--text-muted)] m-0">
                Escala coroplética de densidad: Cobalt Blueprint (&gt;400 vacantes), Tintado (150–400), Superficie (50–149) y Piedra (&lt;50).
              </p>
            </div>

            {/* Tabla de Datos de CCAA */}
            <div className="ledger-card overflow-hidden">
              <div className="p-5 border-b border-[var(--border-subtle)]">
                <h3 className="text-[18px] font-medium text-[var(--text-primary)] m-0">Estadísticas completas por región</h3>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-[14px] border-collapse">
                  <thead>
                    <tr className="bg-[var(--bg-subtle)] text-[var(--text-secondary)] font-mono text-[13px] border-b border-[var(--border-strong)]">
                      <th className="p-4 pl-6 font-medium">Comunidad Autónoma</th>
                      <th className="p-4 font-medium text-right">Vacantes activas</th>
                      <th className="p-4 font-medium text-right">Salario medio</th>
                      <th className="p-4 pr-6 font-medium text-right">Explorar</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-subtle)]">
                    {stats.map((s) => (
                      <tr key={s.name} className="hover:bg-[var(--bg-canvas)] transition-colors">
                        <td className="p-4 font-medium text-[var(--text-primary)] pl-6">{s.name}</td>
                        <td className="p-4 font-mono tabular-nums text-right text-[var(--text-secondary)]">{s.count.toLocaleString('es-ES')}</td>
                        <td className="p-4 font-mono tabular-nums text-right font-medium text-[var(--status-emerald)]">
                          {s.averageSalary ? `${s.averageSalary.toLocaleString('es-ES')}€` : 'N/D'}
                        </td>
                        <td className="p-4 pr-6 text-right">
                          <Link
                            href={
                              s.name === 'Remoto'
                                ? '/trabajo-remoto'
                                : ['madrid', 'barcelona', 'valencia', 'malaga', 'sevilla', 'bilbao', 'zaragoza'].includes(slugify(s.name))
                                  ? `/trabajo-${slugify(s.name)}`
                                  : `/trabajos/informatica-tecnologia-en-${slugify(s.name)}`
                            }
                            className="link-arrow text-[14px] text-[var(--accent-primary)]"
                          >
                            Ver vacantes →
                          </Link>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          {/* Sidebar */}
          <aside className="lg:col-span-4 space-y-5 lg:sticky lg:top-[88px]">
            <SubscribeForm location="España (Mapa de Empleo)" />

            <div className="ledger-card p-6 space-y-3">
              <h3 className="text-[17px] font-medium text-[var(--text-primary)] m-0">Datos clave detectados</h3>
              <ul className="text-[14px] text-[var(--text-secondary)] space-y-2.5 list-disc pl-4 m-0">
                <li>El <strong className="font-medium text-[var(--text-primary)]">teletrabajo</strong> (Remoto) es el segundo foco con más ofertas activas.</li>
                <li><strong className="font-medium text-[var(--text-primary)]">Madrid</strong> y <strong className="font-medium text-[var(--text-primary)]">Cataluña</strong> concentran la mayor variedad presencial.</li>
                <li>Andalucía (Málaga) y Comunidad Valenciana registran crecimientos sostenidos en datos y DevOps.</li>
              </ul>
            </div>

            <AdBanner variant="sidebar" />
          </aside>
        </div>
      </div>
    </main>
  );
}



