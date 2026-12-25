import { NextRequest, NextResponse } from 'next/server';
import crypto from 'crypto';
import { isReportTokenJtiRevoked, verifyReportToken } from '@/lib/reportToken';
import { calculateSalaryStats, TECH_DETAILS, DISPLAY_CITIES, type SalaryData } from '@/lib/salarios';
import pool from '@/lib/db';
import { checkoutLimiter, execLocalRedisCommands, getClientIp } from '@/lib/rate-limit';
import { buildStructuredReportPdfBuffer } from '@/lib/pdfGenerator';
import { escapeCsvCell } from '@/lib/paymentsLedger';
import { extractAnnualSalaryEur } from '@/lib/salary';

export const dynamic = 'force-dynamic';

interface CachedReportBundle {
  baseStats: SalaryData;
  cities: Array<{ slug: string; label: string; median: number | null; average: number | null; count: number }>;
  techs: Array<{ tech: string; median: number | null; average: number | null; count: number }>;
  cachedAt: number;
}

interface CachedCsvPayload {
  header: string;
  body: string;
  cachedAt: number;
}

let cachedBundle: CachedReportBundle | null = null;
let cachedCsv: CachedCsvPayload | null = null;
const CACHE_REPORT_TTL = 15 * 60 * 1000;
const REDIS_BUNDLE_KEY = 'cache:report:bundle:v1';

async function runBatched<T, R>(items: T[], batchSize: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = [];
  for (let i = 0; i < items.length; i += batchSize) {
    const chunk = items.slice(i, i + batchSize);
    const chunkRes = await Promise.all(chunk.map(fn));
    results.push(...chunkRes);
  }
  return results;
}

async function getOrComputeReportBundle(): Promise<CachedReportBundle> {
  const now = Date.now();
  if (cachedBundle && now - cachedBundle.cachedAt < CACHE_REPORT_TTL) {
    return cachedBundle;
  }

  const redisUrl = process.env.REDIS_URL;
  if (redisUrl) {
    try {
      const [raw] = await execLocalRedisCommands(redisUrl, [['GET', REDIS_BUNDLE_KEY]]);
      if (typeof raw === 'string' && raw) {
        const parsed = JSON.parse(raw) as CachedReportBundle;
        if (parsed?.baseStats && Array.isArray(parsed.cities) && Array.isArray(parsed.techs)) {
          cachedBundle = { ...parsed, cachedAt: now };
          return cachedBundle;
        }
      }
    } catch {}
  }

  const baseStats = await calculateSalaryStats('', '', '');
  const citySlugs = Object.keys(DISPLAY_CITIES).slice(0, 7);
  const cities = await runBatched(citySlugs, 4, async (cSlug) => {
    const cs = await calculateSalaryStats('', cSlug, '');
    return {
      slug: cSlug,
      label: DISPLAY_CITIES[cSlug].label,
      median: cs.median ?? null,
      average: cs.average ?? null,
      count: Number(cs.count || 0),
    };
  });

  const topTechSlugs = Object.keys(TECH_DETAILS).slice(0, 20);
  const techs = await runBatched(topTechSlugs, 4, async (tech) => {
    const ts = await calculateSalaryStats(tech, '', '');
    return {
      tech,
      median: ts.median ?? null,
      average: ts.average ?? null,
      count: Number(ts.count || 0),
    };
  });

  const bundle: CachedReportBundle = { baseStats, cities, techs, cachedAt: now };
  cachedBundle = bundle;

  if (redisUrl) {
    await execLocalRedisCommands(redisUrl, [
      ['SET', REDIS_BUNDLE_KEY, JSON.stringify(bundle), 'EX', '900'],
    ]).catch(() => {});
  }

  return bundle;
}

const REDIS_CSV_KEY = 'cache:report:csv:v1';

async function getOrComputeCsvPayload(): Promise<CachedCsvPayload> {
  const now = Date.now();
  if (cachedCsv && now - cachedCsv.cachedAt < CACHE_REPORT_TTL) {
    return cachedCsv;
  }

  // R3-M03-021: Cachear CSV en Redis (TTL 15 min) para reducir presión de heap en portal-web
  const redisUrl = (process.env.REDIS_URL || '').trim();
  if (redisUrl) {
    try {
      const [raw] = await execLocalRedisCommands(redisUrl, [['GET', REDIS_CSV_KEY]]);
      if (typeof raw === 'string' && raw) {
        const parsed = JSON.parse(raw) as CachedCsvPayload;
        if (parsed?.header && typeof parsed?.body === 'string') {
          cachedCsv = { ...parsed, cachedAt: now };
          return cachedCsv;
        }
      }
    } catch {}
  }

  const histClient = await pool.connect();
  let histRows: any[] = [];
  let totalMatching = 0;
  try {
    const countRes = await histClient
      .query(
        `SELECT COUNT(*) AS total
         FROM jobs
         WHERE (is_active = TRUE OR expired_at >= DATE_SUB(NOW(), INTERVAL 12 MONTH) OR created_at >= DATE_SUB(NOW(), INTERVAL 12 MONTH))
           AND (moderation_status IS NULL OR moderation_status NOT IN ('pending_ai','flagged_ai','manual_rejected'))
           AND ((salary_min IS NOT NULL AND salary_min > 0) OR (salary IS NOT NULL AND salary != 'Consultar' AND salary != ''))`
      )
      .catch(() => ({ rows: [] as any[] }));
    totalMatching = Number(countRes.rows?.[0]?.total || 0);

    const histRes = await histClient.query(
      `SELECT id, title_es, title, company, location, work_mode, category, salary, salary_min, salary_max, salary_currency, created_at, is_active, expired_at
       FROM jobs
       WHERE (is_active = TRUE OR expired_at >= DATE_SUB(NOW(), INTERVAL 12 MONTH) OR created_at >= DATE_SUB(NOW(), INTERVAL 12 MONTH))
         AND (moderation_status IS NULL OR moderation_status NOT IN ('pending_ai','flagged_ai','manual_rejected'))
         AND ((salary_min IS NOT NULL AND salary_min > 0) OR (salary IS NOT NULL AND salary != 'Consultar' AND salary != ''))
       ORDER BY created_at DESC
       LIMIT 5000`
    );
    histRows = histRes.rows || [];
  } finally {
    histClient.release();
  }

  const truncNote = totalMatching > histRows.length ? `# Filas: ${histRows.length} / Total: ${totalMatching} (muestra truncada a las 5.000 más recientes)\n` : '';
  const header =
    truncNote +
    [
      'job_id',
      'titulo',
      'empresa',
      'ubicacion',
      'modalidad',
      'categoria',
      'salario_publicado',
      'salario_anual_eur_estimado',
      'divisa',
      'fecha_publicacion',
      'estado',
    ].join(',');

  const lines: string[] = new Array(histRows.length);
  for (let i = 0; i < histRows.length; i++) {
    const row = histRows[i];
    const estEur = extractAnnualSalaryEur(row, { minEur: 8000, maxEur: 300000 });
    lines[i] = [
      escapeCsvCell(row.id),
      escapeCsvCell(row.title_es || row.title || ''),
      escapeCsvCell(row.company || ''),
      escapeCsvCell(row.location || ''),
      escapeCsvCell(row.work_mode || ''),
      escapeCsvCell(row.category || ''),
      escapeCsvCell(row.salary || ''),
      escapeCsvCell(estEur ?? ''),
      escapeCsvCell(row.salary_currency || 'EUR'),
      escapeCsvCell(row.created_at ? new Date(row.created_at).toISOString().slice(0, 10) : ''),
      escapeCsvCell(row.is_active ? 'activa' : 'archivada'),
    ].join(',');
  }

  const payload: CachedCsvPayload = { header, body: lines.join('\n'), cachedAt: now };
  cachedCsv = payload;
  if (redisUrl && Buffer.byteLength(payload.body, 'utf8') < 4 * 1024 * 1024) {
    await execLocalRedisCommands(redisUrl, [
      ['SET', REDIS_CSV_KEY, JSON.stringify({ header: payload.header, body: payload.body }), 'EX', '900'],
    ]).catch(() => {});
  }
  return payload;
}

export async function GET(request: NextRequest) {
  // VULN-29: Rate limiting por IP para mitigar saturación de descargas y abuso de ancho de banda
  const ip = getClientIp(request);
  const rateLimit = await checkoutLimiter.limitAsync(`download_${ip}`);
  if (!rateLimit.success) {
    return new NextResponse('Demasiadas solicitudes de descarga. Por favor, espera unos momentos.', { status: 429 });
  }

  const { searchParams } = new URL(request.url);
  const token = searchParams.get('token');

  if (!token) {
    return NextResponse.json(
      { error: 'Token de descarga ausente. Acceso no autorizado al informe de mercado.' },
      { status: 401 }
    );
  }

  const verified = verifyReportToken(token);
  if (!verified.valid || !verified.sessionId || (await isReportTokenJtiRevoked(verified.jti))) {
    return NextResponse.json(
      { error: 'El enlace de descarga es inválido o ha expirado (validez de 24 horas). Por favor, solicita uno nuevo desde tu correo de confirmación.' },
      { status: 403 }
    );
  }

  // B2B-025: Solo verificar cuota disponible primero; incrementar únicamente tras compilar el archivo
  const checkClient = await pool.connect();
  try {
    const quotaRes = await checkClient.query(
      'SELECT download_count, COALESCE(max_downloads, 5) AS max_downloads FROM report_downloads WHERE session_id = $1 LIMIT 1',
      [verified.sessionId]
    );
    if (quotaRes.rows && quotaRes.rows.length > 0) {
      const curCount = Number(quotaRes.rows[0].download_count || 0);
      const maxDl = Number(quotaRes.rows[0].max_downloads || 5);
      if (curCount >= maxDl) {
        return NextResponse.json(
          { error: 'Has alcanzado el límite máximo de descargas (5 descargas) o esta compra fue revocada. Contacta con soporte si requieres ayuda.' },
          { status: 403 }
        );
      }
    }
  } catch (dbErr) {
    console.error('Error consultando cuota de descargas del informe:', dbErr);
    return NextResponse.json(
      { error: 'No se pudo verificar la licencia de descarga en base de datos.' },
      { status: 500 }
    );
  } finally {
    checkClient.release();
  }

  async function consumeDownloadQuotaOnce() {
    const updClient = await pool.connect();
    try {
      let counted = false;
      try {
        const insertRes = await updClient.query(
          "INSERT INTO report_downloads (session_id, email, plan, download_count, max_downloads, last_downloaded_at) VALUES ($1, $2, $3, 1, 5, NOW())",
          [verified.sessionId, verified.email || '', verified.plan || 'full']
        );
        counted = insertRes.rowCount === 1;
      } catch (insertErr: any) {
        const errMsg = (insertErr?.message || '').toLowerCase();
        const isDuplicate =
          errMsg.includes('duplicate') ||
          errMsg.includes('1062') ||
          errMsg.includes('er_dup_entry') ||
          errMsg.includes('unique');
        if (!isDuplicate) throw insertErr;
      }

      if (!counted) {
        const updateRes = await updClient.query(
          "UPDATE report_downloads SET download_count = download_count + 1, last_downloaded_at = NOW() WHERE session_id = $1 AND download_count < COALESCE(max_downloads, 5)",
          [verified.sessionId]
        );
        if (updateRes.rowCount !== 1) {
          return false;
        }
      }
      return true;
    } finally {
      updClient.release();
    }
  }

  try {
    const isEnterprise = verified.plan === 'enterprise';
    const isSummary = verified.plan === 'summary' || verified.plan === 'free_summary';
    const bundle = await getOrComputeReportBundle();
    const stats = bundle.baseStats;

    const reportData = {
      titulo: `Informe de Mercado IT España 2026 — ${isEnterprise ? 'Edición Enterprise / Empresas' : isSummary ? 'Resumen Ejecutivo' : 'Edición Completa'}`,
      licencia: {
        titular: verified.email,
        tipo_plan: verified.plan,
        fecha_emision: new Date().toISOString(),
        id_transaccion: verified.sessionId,
      },
      resumen_ejecutivo: {
        total_ofertas_analizadas: stats.count || 0,
        mediana_salarial_general: stats.median || 0,
        salario_promedio: stats.average || 0,
        percentil_25: stats.p25 || 0,
        percentil_75: stats.p75 || 0,
        salario_minimo_registrado: stats.min || 0,
        salario_maximo_registrado: stats.max || 0,
      },
      ciudades: isSummary ? [] : bundle.cities,
      tecnologias: isSummary ? [] : bundle.techs.slice(0, isEnterprise ? 20 : 12),
      tablas_de_referencia: {
        tecnologias: TECH_DETAILS,
        ciudades: DISPLAY_CITIES,
      },
      aviso_confidencialidad: 'Este informe es para uso exclusivo del titular registrado y no puede ser redistribuido públicamente sin autorización previa.'
    };

    const requestedFormat = (searchParams.get('format') || '').toLowerCase();

    if (requestedFormat === 'csv' && isEnterprise) {
      const csvPayload = await getOrComputeCsvPayload();
      if (!(await consumeDownloadQuotaOnce())) {
        return NextResponse.json(
          { error: 'Has alcanzado el límite máximo de descargas (5 descargas) para esta compra.' },
          { status: 403 }
        );
      }

      const buyerHash = crypto
        .createHash('sha256')
        .update((verified.email || verified.sessionId).toLowerCase())
        .digest('hex')
        .slice(0, 12);
      const licenseComment = `# Licencia: ${buyerHash} | Plan: ${verified.plan} | Ref: ${verified.sessionId.slice(-10)}`;

      const encoder = new TextEncoder();
      const stream = new ReadableStream({
        start(controller) {
          controller.enqueue(encoder.encode(`\uFEFF${licenseComment}\n${csvPayload.header}\n`));
          if (csvPayload.body) {
            const CHUNK_SIZE = 64 * 1024;
            for (let i = 0; i < csvPayload.body.length; i += CHUNK_SIZE) {
              controller.enqueue(encoder.encode(csvPayload.body.slice(i, i + CHUNK_SIZE)));
            }
          }
          controller.close();
        },
      });

      return new NextResponse(stream, {
        status: 200,
        headers: {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': `attachment; filename="dataset_salarios_it_12m_${verified.sessionId.slice(-8)}.csv"`,
          'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
          'X-Content-Type-Options': 'nosniff',
        },
      });
    }

    if (requestedFormat === 'json' && !isSummary) {
      const jsonFilename = `informe_mercado_it_2026_${verified.plan}.json`;
      const payload = JSON.stringify(reportData, null, 2);
      if (!(await consumeDownloadQuotaOnce())) {
        return NextResponse.json(
          { error: 'Has alcanzado el límite máximo de descargas (5 descargas) para esta compra.' },
          { status: 403 }
        );
      }
      return new NextResponse(payload, {
        status: 200,
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'Content-Disposition': `attachment; filename="${jsonFilename}"`,
          'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
          'X-Content-Type-Options': 'nosniff',
        },
      });
    }

    const fmtEur = (n: number | null | undefined) =>
      typeof n === 'number' && Number.isFinite(n) && n > 0 ? `${Math.round(n).toLocaleString('es-ES')} €` : 'N/D';
    const maxCityMedian = Math.max(1, ...bundle.cities.map((c) => c.median || c.average || 0));
    const tables: Array<{ title: string; headers: string[]; colWidths: number[]; rows: string[][] }> = [];
    if (!isSummary) {
      tables.push({
        title: 'Desglose Salarial por Ciudades (España)',
        headers: ['Ciudad', 'Mediana Bruta', 'Media Bruta', 'Muestra'],
        colWidths: [170, 115, 115, 115],
        rows: bundle.cities.map((c) => [c.label, fmtEur(c.median ?? c.average), fmtEur(c.average), `${c.count} ofertas`]),
      });
    }
    if (!isSummary && (verified.plan === 'enterprise' || verified.plan === 'pro' || verified.plan === 'full')) {
      const sliceTechs = bundle.techs.slice(0, isEnterprise ? 20 : 12);
      tables.push({
        title: `Desglose por Tecnología (${verified.plan.toUpperCase()})`,
        headers: ['Tecnología', 'Mediana Bruta', 'Media Bruta', 'Muestra'],
        colWidths: [170, 115, 115, 115],
        rows: sliceTechs.map((t) => [t.tech.toUpperCase(), fmtEur(t.median ?? t.average), fmtEur(t.average), `${t.count} ofertas`]),
      });
    }

    const pdfBuffer = buildStructuredReportPdfBuffer({
      title: reportData.titulo,
      subtitle: 'Estadísticas verificadas de compensación técnica y contratación en España (EUR anual bruto).',
      licenseText: `Titular: ${verified.email || 'Cliente'} | Plan: ${verified.plan} | Ref: ${verified.sessionId.slice(-12)} | Emisión: ${reportData.licencia.fecha_emision.slice(0, 10)}`,
      kpis: [
        { label: 'Muestra Analizada', value: String(reportData.resumen_ejecutivo.total_ofertas_analizadas) },
        { label: 'Mediana (P50)', value: fmtEur(reportData.resumen_ejecutivo.mediana_salarial_general) },
        { label: 'Percentil 25', value: fmtEur(reportData.resumen_ejecutivo.percentil_25) },
        { label: 'Percentil 75', value: fmtEur(reportData.resumen_ejecutivo.percentil_75) },
      ],
      highlights: isSummary
        ? [
            `Salario promedio observado: ${fmtEur(reportData.resumen_ejecutivo.salario_promedio)}.`,
            'Actualiza a la Edición Completa o Empresas para acceder al desglose por 7 ciudades y 20 tecnologías.',
          ]
        : [
            `Junior (P25): ${fmtEur(reportData.resumen_ejecutivo.percentil_25)} | Mid (P50): ${fmtEur(reportData.resumen_ejecutivo.mediana_salarial_general)} | Senior (P75): ${fmtEur(reportData.resumen_ejecutivo.percentil_75)}.`,
            `Rango observado en el mercado: ${fmtEur(reportData.resumen_ejecutivo.salario_minimo_registrado)} - ${fmtEur(reportData.resumen_ejecutivo.salario_maximo_registrado)}.`,
            'Transparencia Directiva (UE) 2023/970: incluir banda salarial mejora la conversión de candidatos.',
          ],
      barsSection: isSummary
        ? undefined
        : {
            title: 'Comparativa Salarial por Ciudad (Mediana Anual)',
            items: bundle.cities.map((c) => {
              const val = c.median ?? c.average ?? 0;
              return { label: c.label, value: val, maxValue: maxCityMedian, formattedValue: fmtEur(val) };
            }),
          },
      tables,
      footerDisclaimer: reportData.aviso_confidencialidad,
    });
    const pdfFilename = `informe_mercado_it_2026_${verified.plan}.pdf`;

    if (!(await consumeDownloadQuotaOnce())) {
      return NextResponse.json(
        { error: 'Has alcanzado el límite máximo de descargas (5 descargas) para esta compra.' },
        { status: 403 }
      );
    }

    return new NextResponse(new Uint8Array(pdfBuffer), {
      status: 200,
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `attachment; filename="${pdfFilename}"`,
        'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch (error: any) {
    console.error('Error al generar la descarga del informe IT:', error);
    return NextResponse.json(
      { error: 'Ocurrió un error al compilar los datos del informe.' },
      { status: 500 }
    );
  }
}

