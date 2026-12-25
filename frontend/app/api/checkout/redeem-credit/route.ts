import { NextResponse } from 'next/server';
import { revalidatePath, revalidateTag } from 'next/cache';
import crypto from 'crypto';
import pool from '@/lib/db';
import { checkoutLimiter, getClientIp } from '@/lib/rate-limit';
import { BASE_URL } from '@/lib/constants';
import { isValidApiOrigin } from '@/lib/urlSafety';
import { isSafePublicUrlWithDns } from '@/lib/urlSafetyServer';
import { verifyTurnstileToken } from '@/lib/turnstile';
import { getRecruiterSessionEmail } from '@/lib/recruiterSession';
import { getJobSlug, slugify } from '@/lib/slug';
import { categoryToSectorSlug } from '@/lib/sectorParser';
import { requestGoogleIndexing } from '@/lib/googleIndexing';
import { submitUrlsToIndexNow } from '@/lib/indexNow';
import { sendTelegramAdminMessage } from '@/lib/telegramAdmin';

const ALLOWED_CATEGORIES = new Set([
  'Backend',
  'Frontend',
  'Fullstack',
  'Cloud & DevOps',
  'Data & AI',
  'Mobile',
  'Ciberseguridad',
  'QA',
  'Otros',
]);
const EVASIVE_SALARY_RE =
  /^(?:a\s+convenir|seg[uú]n\s+val[ií]a|competitivo|consultar|n\/?a|negociable|por\s+definir)$/i;

export async function POST(request: Request) {
  if (!isValidApiOrigin(request, BASE_URL)) {
    return NextResponse.json({ error: 'Origen de petición no autorizado' }, { status: 403 });
  }

  const recruiterEmail = await getRecruiterSessionEmail();
  if (!recruiterEmail) {
    return NextResponse.json(
      { error: 'Sesión de reclutador requerida. Inicia sesión en /empresa-dashboard para canjear tus créditos.' },
      { status: 401 }
    );
  }

  const ip = getClientIp(request);
  const rateLimit = await checkoutLimiter.limitAsync(ip);
  if (!rateLimit.success) {
    return new NextResponse('Too Many Requests', { status: 429 });
  }

  try {
    const body = await request.json().catch(() => ({}));
    const turnstileOk = await verifyTurnstileToken(body.turnstileToken || body['cf-turnstile-response'], ip);
    if (!turnstileOk) {
      return NextResponse.json(
        { error: 'Verificación anti-bot fallida. Recarga e inténtalo de nuevo.' },
        { status: 400 }
      );
    }

    const {
      title,
      company,
      company_phone,
      company_nif,
      company_fiscal_address,
      privacy_accepted,
      waiver_accepted,
      location,
      salary,
      description_snippet,
      url_source,
      category,
    } = body;

    if (privacy_accepted !== true || waiver_accepted !== true) {
      return NextResponse.json(
        { error: 'Debes aceptar la Política de Privacidad y las condiciones de publicación inmediata.' },
        { status: 400 }
      );
    }
    if (typeof title !== 'string' || title.trim().length < 5 || title.trim().length > 150) {
      return NextResponse.json({ error: 'El título debe tener entre 5 y 150 caracteres.' }, { status: 400 });
    }
    if (typeof company !== 'string' || company.trim().length < 2 || company.trim().length > 120) {
      return NextResponse.json({ error: 'La empresa debe tener entre 2 y 120 caracteres.' }, { status: 400 });
    }
    const cleanUrlSource = typeof url_source === 'string' ? url_source.trim() : '';
    if (!cleanUrlSource || cleanUrlSource.length > 500 || !(await isSafePublicUrlWithDns(cleanUrlSource))) {
      return NextResponse.json({ error: 'La URL de candidatura no es válida o no está permitida.' }, { status: 400 });
    }
    const cleanSalary = typeof salary === 'string' ? salary.trim() : '';
    if (cleanSalary.length < 3 || cleanSalary.length > 80 || !/\d/.test(cleanSalary) || EVASIVE_SALARY_RE.test(cleanSalary)) {
      return NextResponse.json(
        { error: 'La banda salarial numérica es obligatoria (Directiva UE 2023/970).' },
        { status: 400 }
      );
    }
    const cleanDesc = typeof description_snippet === 'string' ? description_snippet.trim() : '';
    if (cleanDesc.length < 50 || cleanDesc.length > 15000) {
      return NextResponse.json({ error: 'La descripción debe tener entre 50 y 15.000 caracteres.' }, { status: 400 });
    }

    const cleanLocation = typeof location === 'string' && location.trim().length >= 2 ? location.trim().slice(0, 120) : 'Remoto';
    const cleanCategory = typeof category === 'string' && ALLOWED_CATEGORIES.has(category.trim()) ? category.trim() : 'Otros';
    const cleanPhone = typeof company_phone === 'string' && company_phone.trim() ? company_phone.trim().slice(0, 30) : null;
    const cleanNif = typeof company_nif === 'string' && company_nif.trim() ? company_nif.trim().slice(0, 64) : null;
    const cleanFiscalAddress =
      typeof company_fiscal_address === 'string' && company_fiscal_address.trim()
        ? company_fiscal_address.trim().slice(0, 255)
        : null;

    const jobId = crypto.randomUUID();
    const client = await pool.connect();
    let targetPlan = 'destacado_pro';
    let remainingTotal = 0;

    try {
      await client.query('START TRANSACTION');

      const creditRes = await client.query(
        `SELECT id, target_job_plan, credits_remaining
         FROM recruiter_credits
         WHERE company_email = $1
           AND credits_remaining > 0
           AND (expires_at IS NULL OR expires_at > NOW())
         ORDER BY expires_at ASC, id ASC
         LIMIT 1
         FOR UPDATE`,
        [recruiterEmail]
      );
      const packRow = creditRes.rows?.[0];
      if (!packRow) {
        await client.query('ROLLBACK');
        return NextResponse.json(
          { error: 'No dispones de créditos activos en tu bolsa B2B.' },
          { status: 402 }
        );
      }

      targetPlan = packRow.target_job_plan === 'destacado_enterprise' ? 'destacado_enterprise' : 'destacado_pro';

      const updRes = await client.query(
        `UPDATE recruiter_credits
         SET credits_remaining = credits_remaining - 1
         WHERE id = $1 AND credits_remaining > 0`,
        [packRow.id]
      );
      if (updRes.rowCount !== 1) {
        await client.query('ROLLBACK');
        return NextResponse.json({ error: 'No se pudo reservar el crédito. Inténtalo de nuevo.' }, { status: 409 });
      }

      await client.query(
        `INSERT INTO jobs (id, title, company, company_slug, company_email, location, salary, description_snippet, url_source, category, is_active, is_featured, moderation_status, featured_expires_at, created_at, plan)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, TRUE, TRUE, 'auto_paid', DATE_ADD(NOW(), INTERVAL 30 DAY), NOW(), $11)`,
        [
          jobId,
          title.trim(),
          company.trim(),
          slugify(company.trim()).slice(0, 255) || null,
          recruiterEmail,
          cleanLocation,
          cleanSalary,
          cleanDesc.slice(0, 2000),
          cleanUrlSource,
          cleanCategory,
          targetPlan,
        ]
      );

      await client.query(
        `INSERT INTO sponsored_jobs (company_name, company_email, company_phone, company_nif, company_fiscal_address, job_title, job_location, job_salary, job_description, job_url, plan, status, stripe_session_id, job_id, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, 'aprobado', $12, $13, NOW())`,
        [
          company.trim(),
          recruiterEmail,
          cleanPhone,
          cleanNif,
          cleanFiscalAddress,
          title.trim(),
          cleanLocation,
          cleanSalary,
          cleanDesc,
          cleanUrlSource,
          targetPlan,
          `credit:${packRow.id}:${jobId}`,
          jobId,
        ]
      );

      const remRes = await client.query(
        `SELECT COALESCE(SUM(credits_remaining), 0) AS total
         FROM recruiter_credits
         WHERE company_email = $1 AND credits_remaining > 0 AND (expires_at IS NULL OR expires_at > NOW())`,
        [recruiterEmail]
      );
      remainingTotal = Number(remRes.rows?.[0]?.total || 0);

      await client.query('COMMIT');
    } catch (txErr) {
      try {
        await client.query('ROLLBACK');
      } catch {}
      throw txErr;
    } finally {
      client.release();
    }

    try {
      revalidateTag('jobs:list');
      revalidateTag('salaries:stats');
      revalidatePath('/');
    } catch {}

    const jobSlug = getJobSlug({
      id: jobId,
      title: title.trim(),
      location: cleanLocation,
      company: company.trim(),
    });

    // R3-M03-014: Indexación Google/IndexNow y alerta Telegram al canjear créditos de Packs B2B
    const jobUrl = `${BASE_URL}/job/${jobSlug}`;
    const indexNowUrls = [jobUrl];
    if (company.trim()) indexNowUrls.push(`${BASE_URL}/empresas/${slugify(company.trim())}`);
    if (cleanCategory) indexNowUrls.push(`${BASE_URL}/trabajos/${categoryToSectorSlug(cleanCategory)}`);
    await Promise.allSettled([
      requestGoogleIndexing(jobUrl, 'URL_UPDATED').then((gRes) => {
        if (gRes.success) {
          pool.query('UPDATE jobs SET google_indexed_at = NOW() WHERE id = $1', [jobId]).catch(() => {});
        }
      }),
      submitUrlsToIndexNow(indexNowUrls),
      sendTelegramAdminMessage(
        `🎫 <b>OFERTA PUBLICADA CON CRÉDITO B2B</b>\n\n🏢 <b>Empresa:</b> ${company.trim().replace(/[<>]/g, '')}\n📌 <b>Plan:</b> ${targetPlan}${targetPlan === 'destacado_enterprise' ? ' (difusión multicanal)' : ''}\n🔗 ${jobUrl}`,
        { topic: 'business', parseMode: 'HTML' }
      ),
    ]);

    return NextResponse.json({
      success: true,
      jobId,
      jobSlug,
      targetPlan,
      creditsRemaining: remainingTotal,
    });
  } catch (err) {
    console.error('[checkout/redeem-credit] Error canjeando crédito B2B:', err);
    return NextResponse.json(
      { error: 'Error interno al publicar con crédito disponible.' },
      { status: 500 }
    );
  }
}
