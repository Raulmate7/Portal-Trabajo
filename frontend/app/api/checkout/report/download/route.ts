import { NextRequest, NextResponse } from 'next/server';
import { verifyReportToken } from '@/lib/reportToken';
import { calculateSalaryStats, TECH_DETAILS, DISPLAY_CITIES } from '@/lib/salarios';
import pool from '@/lib/db';
import { checkoutLimiter, getClientIp } from '@/lib/rate-limit';
import { buildSimplePdfBuffer } from '@/lib/pdfGenerator';
import { escapeCsvCell } from '@/lib/paymentsLedger';
import { extractAnnualSalaryEur } from '@/lib/salary';

export const dynamic = 'force-dynamic';

// VULN-27: Caché en memoria para evitar recálculos salariales masivos y saturación de memoria (OOM)
interface CachedReportBase {
  stats: any;
  cachedAt: number;
}
let cachedReportBase: CachedReportBase | null = null;
const CACHE_REPORT_TTL = 15 * 60 * 1000; // 15 minutos

async function getOrComputeSalaryStats() {
  const now = Date.now();
  if (cachedReportBase && (now - cachedReportBase.cachedAt < CACHE_REPORT_TTL)) {
    return cachedReportBase.stats;
  }
  const stats = await calculateSalaryStats('', '', '');
  cachedReportBase = { stats, cachedAt: now };
  return stats;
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
  if (!verified.valid || !verified.sessionId) {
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
    const isSummary = verified.plan === 'summary';
    const stats = await getOrComputeSalaryStats();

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
      tablas_de_referencia: {
        tecnologias: TECH_DETAILS,
        ciudades: DISPLAY_CITIES,
      },
      aviso_confidencialidad: 'Este informe es para uso exclusivo del titular registrado y no puede ser redistribuido públicamente sin autorización previa.'
    };

    const requestedFormat = (searchParams.get('format') || '').toLowerCase();

    // B2B-024: Exportador CSV histórico de últimos 12 meses para edición Enterprise
    if (requestedFormat === 'csv' && isEnterprise) {
      const histClient = await pool.connect();
      let histRows: any[] = [];
      try {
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

      const csvHeader = [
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

      const csvLines = histRows.map((row) => {
        const estEur = extractAnnualSalaryEur(row, { minEur: 8000, maxEur: 300000 });
        return [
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
      });

      const csvContent = `\uFEFF${csvHeader}\n${csvLines.join('\n')}`;
      if (!(await consumeDownloadQuotaOnce())) {
        return NextResponse.json(
          { error: 'Has alcanzado el límite máximo de descargas (5 descargas) para esta compra.' },
          { status: 403 }
        );
      }

      return new NextResponse(csvContent, {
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

    const extraLines: string[] = [];
    if (!isSummary) {
      const citySlugs = Object.keys(DISPLAY_CITIES).slice(0, 7);
      const cityStats = await Promise.all(
        citySlugs.map(async (cSlug) => {
          const cs = await calculateSalaryStats('', cSlug, '');
          return `${DISPLAY_CITIES[cSlug].label}: Mediana ${cs.median ?? cs.average ?? 'N/D'} EUR | Media ${cs.average ?? 'N/D'} EUR (muestra: ${cs.count})`;
        })
      );
      extraLines.push('------------------------------------------------------------------------');
      extraLines.push('DESGLOSE SALARIAL POR CIUDADES PRINCIPALES (ESPANA)');
      extraLines.push(...cityStats);
      extraLines.push('------------------------------------------------------------------------');
      extraLines.push('TABLAS DE NEGOCIACION LABORAL Y CONTRATACION');
      extraLines.push(`- Junior (P25): ${reportData.resumen_ejecutivo.percentil_25} EUR | Posiciones 0-2 anos y onboarding`);
      extraLines.push(`- Mid-Level (P50): ${reportData.resumen_ejecutivo.mediana_salarial_general} EUR | Referencia competitiva estandar`);
      extraLines.push(`- Senior (P75): ${reportData.resumen_ejecutivo.percentil_75} EUR | Perfiles autonomos / arquitectura`);
      extraLines.push('- Recomendacion: incluir banda transparente en oferta reduce tiempo de contratacion y cumple Directiva UE 2023/970.');
    }

    if (verified.plan === 'enterprise' || verified.plan === 'pro' || verified.plan === 'full') {
      extraLines.push('------------------------------------------------------------------------');
      extraLines.push(`DESGLOSE POR TECNOLOGIA (${verified.plan.toUpperCase()})`);
      const topTechs = Object.keys(TECH_DETAILS).slice(0, verified.plan === 'enterprise' ? 20 : 12);
      const topStats = await Promise.all(
        topTechs.map(async (tech) => {
          const s = await calculateSalaryStats(tech, '', '');
          return `${tech.toUpperCase()}: Mediana ${s.median ?? s.average ?? 'N/D'} EUR | Media ${s.average ?? 'N/D'} EUR | Muestra: ${s.count}`;
        })
      );
      extraLines.push(...topStats);
    }

    const pdfBuffer = buildSimplePdfBuffer(reportData.titulo, [
      `Titular: ${verified.email || 'Cliente'} | Plan: ${verified.plan} | Ref: ${verified.sessionId}`,
      `Fecha de emisión: ${reportData.licencia.fecha_emision}`,
      '------------------------------------------------------------------------',
      'RESUMEN EJECUTIVO DE SALARIOS IT EN ESPAÑA (EUR ANUAL BRUTO)',
      `Total ofertas analizadas: ${reportData.resumen_ejecutivo.total_ofertas_analizadas}`,
      `Mediana salarial general: ${reportData.resumen_ejecutivo.mediana_salarial_general} EUR`,
      `Salario promedio: ${reportData.resumen_ejecutivo.salario_promedio} EUR`,
      `Percentil 25 (P25): ${reportData.resumen_ejecutivo.percentil_25} EUR`,
      `Percentil 75 (P75): ${reportData.resumen_ejecutivo.percentil_75} EUR`,
      `Rango observado: ${reportData.resumen_ejecutivo.salario_minimo_registrado} - ${reportData.resumen_ejecutivo.salario_maximo_registrado} EUR`,
      ...extraLines,
      '------------------------------------------------------------------------',
      reportData.aviso_confidencialidad,
    ]);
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

